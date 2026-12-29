import { z } from 'zod';
import { DisplayError } from './sarvam.ts';
import { dayIST, kinds } from './core.ts';

export function isCloud() {
  const { KN_ORIGIN, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!KN_ORIGIN && !SUPABASE_URL && !SUPABASE_ANON_KEY && !SUPABASE_SERVICE_ROLE_KEY) return false;
  if (
    !KN_ORIGIN ||
    !SUPABASE_URL ||
    !SUPABASE_ANON_KEY ||
    !SUPABASE_SERVICE_ROLE_KEY ||
    !KN_ORIGIN.startsWith('https://') ||
    new URL(KN_ORIGIN).origin !== KN_ORIGIN ||
    !SUPABASE_URL.startsWith('https://') ||
    new URL(SUPABASE_URL).origin !== SUPABASE_URL
  )
    throw new DisplayError('Cloud configuration is incomplete. Check the server settings.', 503);
  return true;
}

export type Signed = { id: string; email: string; expires: number; refresh: string };
const address = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const codeInput = z.object({ email: address }).strict();
export const loginInput = z.object({ email: address, token: z.string().regex(/^[0-9]{6}$/) }).strict();

function auth(path: string, body: object) {
  return fetch(process.env.SUPABASE_URL + '/auth/v1/' + path, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    headers: {
      apikey: process.env.SUPABASE_ANON_KEY!,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

const signedReply = z.object({
  user: z.object({ id: z.uuid(), email: address, email_confirmed_at: z.string().min(1) }),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1),
});
async function signed(res: Response, rejected: string): Promise<Signed> {
  // Only these mean the code or token was refused. Anything else is an outage, also 401, which is what
  // Supabase answers when the project's API key is wrong.
  if ([400, 403, 422].includes(res.status)) throw new DisplayError(rejected, 401);
  const reply = signedReply.safeParse(res.ok ? await res.json() : undefined);
  if (!reply.success) throw new DisplayError('Sign-in is unavailable right now. Try again shortly.', 503);
  const { user, expires_in, refresh_token } = reply.data;
  return {
    id: user.id,
    email: user.email,
    expires: Date.now() + 1000 * Math.min(3600, expires_in),
    refresh: refresh_token,
  };
}

export async function sendCode(body: unknown): Promise<void> {
  const { email } = codeInput.parse(body);
  const res = await auth('otp', { email, create_user: true });
  if (res.status === 429)
    throw new DisplayError('Too many codes requested. Wait a minute and try again.', 429);
  if (!res.ok) throw new DisplayError('The code could not be sent. Try again shortly.', 503);
}

export async function verifyCode(body: unknown) {
  const { email, token } = loginInput.parse(body);
  return signed(
    await auth('verify', { type: 'email', email, token }),
    'That code is wrong or has expired. Request a new one.',
  );
}

// Signs one address in without an email: Supabase makes the code it would have sent, and that code is used at once.
// It creates the account the first time. Only for the reviewer account, whose fixed code was checked by the caller.
export async function signInDirect(email: string) {
  const down = 'Sign-in is unavailable right now. Try again shortly.';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const res = await fetch(process.env.SUPABASE_URL + '/auth/v1/admin/generate_link', {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    headers: {
      apikey: key,
      ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ type: 'magiclink', email }),
  });
  const made = z.object({ email_otp: z.string().min(1) }).safeParse(res.ok ? await res.json() : undefined);
  if (!made.success) throw new DisplayError(down, 503);
  try {
    return await signed(await auth('verify', { type: 'email', email, token: made.data.email_otp }), down);
  } catch (err) {
    // The code was made a moment ago, so a refusal here is a fault on the server, not a wrong code.
    throw err instanceof DisplayError ? new DisplayError(down, 503) : err;
  }
}

// Throws a 401 only when Supabase refuses the token; an outage is a different status.
export async function refreshSession(refreshToken: string) {
  return signed(
    await auth('token?grant_type=refresh_token', { refresh_token: refreshToken }),
    'Session changed. Reload to sign in again.',
  );
}

export async function database<T>(
  table: 'kn_workspaces' | 'kn_reminders' | 'kn_actions' | 'kn_profiles' | 'kn_usage',
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  query: Record<string, string>,
  body?: object,
): Promise<T[]> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const res = await fetch(process.env.SUPABASE_URL + '/rest/v1/' + table + '?' + new URLSearchParams(query), {
    method,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    headers: {
      apikey: key,
      ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }),
      Prefer: 'return=representation',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 409)
    throw new DisplayError('A saved record already exists. Refresh before continuing.', 409);
  if (!res.ok) throw new DisplayError('Could not access cloud data. Check the project configuration.', 503);
  return res.json();
}

const dueDate = z.union([z.literal(''), z.iso.date().refine((d) => d >= '2000-01-01')]);
const item = z
  .object({
    id: z.uuid(),
    title: z.string().max(180),
    kind: z.enum(kinds),
    status: z.enum(['draft', 'open', 'waiting', 'sent', 'done', 'uncertain', 'booked']),
    due: dueDate.optional(),
  })
  .passthrough();
export const snapshot = z
  .object({
    items: z.array(item).max(2000),
    cfg: z.object({
      name: z.string().max(60),
      language: z.enum(['Hindi', 'English', 'Hinglish']),
      dark: z.boolean(),
      reminderStyle: z.enum(['Mom', 'Girlfriend', 'Friend', 'Father']).optional(),
      ringAfter: z.number().int().min(1).max(15).optional(),
      ringSeconds: z.number().int().min(10).max(60).optional(),
      ringAgain: z.number().int().min(1).max(60).optional(),
      ringTries: z.number().int().min(1).max(5).optional(),
    }),
    chat: z.array(z.object({ role: z.enum(['assistant', 'user']), text: z.string() }).passthrough()).max(200),
    contacts: z
      .array(
        z
          .object({
            id: z.uuid(),
            name: z.string().max(60),
            phone: z.string().max(20),
            email: z.string().max(254),
            instagram: z.string().max(30).optional(),
          })
          .strict(),
      )
      .max(500)
      .optional(),
    draft: z
      .object({ actions: z.array(z.object({}).passthrough()).max(6) })
      .passthrough()
      .optional(),
    doc: z
      .object({ fields: z.array(z.object({}).passthrough()) })
      .passthrough()
      .optional(),
  })
  .strict();

type Row = { version: number; payload: z.infer<typeof snapshot> };
export async function workspace(user: string, data: unknown) {
  const filter = { user_id: 'eq.' + user };
  const req = z
    .discriminatedUnion('op', [
      z.object({ op: z.literal('read') }),
      z.object({
        op: z.literal('save'),
        version: z.number().int().nonnegative(),
        payload: snapshot,
      }),
    ])
    .parse(data);
  if (req.op === 'read') {
    const [row] = await database<Row>('kn_workspaces', 'GET', {
      ...filter,
      select: 'version,payload',
    });
    const reminders = await database<{ item_id: string; due: string }>('kn_reminders', 'GET', {
      ...filter,
      select: 'item_id,due',
      due: 'lte.' + dayIST(),
    });
    return {
      version: row?.version || 0,
      payload: row ? snapshot.parse(row.payload) : null,
      reminders,
    };
  }
  if (Buffer.byteLength(JSON.stringify(req.payload)) > 2000000)
    throw new DisplayError('This workspace exceeds 2 MB.', 413);
  const version = req.version + 1;
  const patch = { payload: req.payload, version };
  const rows = req.version
    ? await database<Row>(
        'kn_workspaces',
        'PATCH',
        { ...filter, version: 'eq.' + req.version, select: 'version' },
        patch,
      )
    : await database<Row>('kn_workspaces', 'POST', { select: 'version' }, { ...patch, user_id: user });
  if (rows[0]?.version !== version)
    throw new DisplayError('Changed on another device. Reload to review the saved version.', 409);
  return { version };
}
