import { randomUUID } from 'node:crypto';
import { start, end, slotIssue, emailOk, type Action } from './core.ts';
import { DisplayError } from './sarvam.ts';

export const googleReady = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export type Account = { token?: string; expires?: number; state?: string; issued?: number; sub?: string };
export function begin(account: Account, origin: string) {
  if (!googleReady()) throw new DisplayError('Add the Google client settings to .env.local, then restart.');
  account.state = randomUUID();
  account.issued = Date.now();
  const scopes = [
    'openid',
    'email',
    'https://www.googleapis.com/auth/gmail.send',
    // Read access is used only to look up replies in threads kalNahi itself started.
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/calendar.freebusy',
    'https://www.googleapis.com/auth/calendar.events.owned',
  ];
  const query = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: origin + '/api/callback',
    scope: scopes.join(' '),
    response_type: 'code',
    access_type: 'online',
    state: account.state,
    prompt: 'select_account',
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + query;
}
export async function finish(account: Account, code: string, state: string, origin: string) {
  if (!state || state !== account.state || Date.now() - (account.issued || 0) > 600000)
    throw new DisplayError('Google login expired.');
  delete account.state;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: origin + '/api/callback',
      grant_type: 'authorization_code',
    }),
  });
  if (!response.ok) throw new DisplayError('Google authorization failed.');
  const token = await response.json();
  const who = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + token.access_token },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!who.ok) throw new DisplayError('Could not confirm the Google account.');
  const { email } = await who.json();
  Object.assign(account, {
    sub: email,
    token: token.access_token,
    expires: Date.now() + token.expires_in * 1000 - 60000,
  });
}
export function signedIn(account: Account) {
  return !!account.token && (account.expires || 0) > Date.now();
}
async function post(account: Account, path: string, body: unknown) {
  if (!signedIn(account)) throw new DisplayError('Reconnect Google from Settings.', 401);
  const res = await fetch(
    (path.startsWith('gmail/') ? 'https://gmail.googleapis.com/' : 'https://www.googleapis.com/') + path,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + account.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(18000),
      redirect: 'error',
      cache: 'no-store',
    },
  );
  if (!res.ok)
    throw new DisplayError(
      'Google returned HTTP ' + res.status + '. Verify the connected account and permissions.',
      502,
    );
  return res.json();
}
export async function free(account: Account, a: Action) {
  const err = slotIssue(a);
  if (err) throw new DisplayError(err);
  const bounds = { timeMin: new Date(start(a)).toISOString(), timeMax: new Date(end(a)).toISOString() };
  const r = await post(account, 'calendar/v3/freeBusy', { ...bounds, items: [{ id: 'primary' }] });
  const c = r.calendars?.primary;
  if (!Array.isArray(c?.busy) || c.errors?.length) throw new DisplayError('Could not verify availability.');
  if (c.busy.length)
    throw new DisplayError('Your primary Google calendar is busy then. Choose another time.', 409);
  return bounds;
}
export async function publishEvent(account: Account, a: Action, id: string) {
  const b = await free(account, a);
  return post(account, 'calendar/v3/calendars/primary/events', {
    id: id.replaceAll('-', ''),
    summary: a.title,
    start: { dateTime: b.timeMin },
    end: { dateTime: b.timeMax },
  });
}
export function encodeMail(a: Action) {
  if (!emailOk(a.recipient) || !a.details.trim() || /[\r\n]/.test(a.title))
    throw new DisplayError('Check the recipient, subject and message.');
  const subject = Buffer.from(a.title).toString('base64');
  const body = Buffer.from(a.details)
    .toString('base64')
    .match(/.{1,76}/g)
    ?.join('\r\n');
  return Buffer.from(
    [
      'To: ' + a.recipient,
      'Subject: =?UTF-8?B?' + subject + '?=',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      body,
    ].join('\r\n'),
  ).toString('base64url');
}
export async function sendEmail(account: Account, a: Action) {
  return post(account, 'gmail/v1/users/me/messages/send', { raw: encodeMail(a) });
}

async function gmail(account: Account, path: string) {
  if (!signedIn(account)) throw new DisplayError('Reconnect Google from Settings.', 401);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, {
    headers: { Authorization: 'Bearer ' + account.token },
    signal: AbortSignal.timeout(18000),
    redirect: 'error',
    cache: 'no-store',
  });
  if (res.status === 403)
    throw new DisplayError(
      'Reply checking needs a new permission. Disconnect and reconnect Google in Settings.',
      403,
    );
  if (res.status === 404) throw new DisplayError('This message is no longer in the connected mailbox.', 404);
  if (!res.ok) throw new DisplayError('Google returned HTTP ' + res.status + '. Try again shortly.', 502);
  return res.json();
}
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
type Mail = {
  id: string;
  internalDate?: string;
  labelIds?: string[];
  snippet?: string;
  payload?: Part & { headers?: { name: string; value: string }[] };
};
function plainText(part?: Part): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data)
    return Buffer.from(part.body.data, 'base64url').toString('utf8');
  for (const child of part.parts ?? []) {
    const text = plainText(child);
    if (text) return text;
  }
  return '';
}
// Keep what the person wrote and drop the quoted copy of the original message.
export function replyText(body: string) {
  const lines = body.replace(/\r/g, '').split('\n');
  const cut = lines.findIndex(
    (line, n) =>
      /^>/.test(line) ||
      /^-{2,}\s*(Original|Forwarded) Message\s*-{2,}/i.test(line) ||
      (/^On .+/.test(line) && (/wrote:\s*$/.test(line) || /wrote:\s*$/.test(lines[n + 1] ?? ''))),
  );
  return (cut < 0 ? lines : lines.slice(0, cut)).join('\n').trim();
}
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
// messageId must come from the server's own receipt ledger, never straight from the browser.
export async function findReply(account: Account, messageId: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(messageId)) throw new DisplayError('Invalid message reference.');
  const sent = await gmail(account, 'messages/' + messageId + '?format=minimal');
  if (typeof sent.threadId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(sent.threadId)) return null;
  const thread = await gmail(account, 'threads/' + sent.threadId + '?format=full');
  const mine = (account.sub || '').toLowerCase();
  const header = (m: Mail, name: string) =>
    m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '';
  const replies = ((thread.messages ?? []) as Mail[]).filter(
    (m) =>
      m.id !== messageId &&
      Number(m.internalDate) >= Number(sent.internalDate) &&
      !m.labelIds?.includes('DRAFT') &&
      (m.labelIds?.includes('INBOX') || !header(m, 'from').toLowerCase().includes(mine)),
  );
  const last = replies.at(-1);
  if (!last) return null;
  const text =
    replyText(plainText(last.payload)) ||
    (last.snippet ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => entities[e]);
  return {
    from: header(last, 'from').slice(0, 200),
    text: text.slice(0, 2000),
    at: Number(last.internalDate) || 0,
    count: replies.length,
  };
}
