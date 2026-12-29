import { NextRequest, NextResponse } from 'next/server';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { z } from 'zod';
import { localPlan, planSchema, empty, kinds, reminderStyles, type Offer, type Connection } from '../../../lib/core';
import {
  reason,
  sarvam,
  DisplayError,
  startExtract,
  pollExtract,
  synthesize,
  transcribe,
  workingStyle,
} from '../../../lib/sarvam';
import { approvedWrite, sentReceipt } from '../../../lib/ledger';
import {
  codeInput,
  isCloud,
  loginInput,
  refreshSession,
  sendCode,
  signInDirect,
  verifyCode,
  workspace,
  type Signed,
} from '../../../lib/cloud';
import { approvalOn, createProfile, getProfile, isAdmin, isReviewer, reviewer, setState, touch, type Profile } from '../../../lib/profile';
import { clientKey, gate } from '../../../lib/gate';
import { allow, giveBack } from '../../../lib/throttle';
import { metered, overLimit, pagesOf, type paidOps } from '../../../lib/meter';
import { checkedLocalProvider, cloudProvider, requestSchema } from '../../../lib/provider';
import * as google from '../../../lib/google';
import { talkInput, talkTurn, voiceOf } from '../../../lib/talkAgent';
import { admin } from '../../../lib/admin';
import { improveInput, improveMail } from '../../../lib/improve';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Session = {
  updated: number;
  google: google.Account;
  jobs: Set<string>;
  user?: { id: string; email: string; expires: number };
  profile?: Profile;
  calls: number[];
  saves: number[];
};
const g = globalThis as typeof globalThis & { kalNahiSessions?: Map<string, Session> };
const sessions = (g.kalNahiSessions ??= new Map<string, Session>());
const languages = z.enum(['Hinglish', 'English', 'Hindi']);
const text = z.string().trim().min(1).max(1600);
const planning = z.object({
  text,
  history: z.array(z.object({ role: z.enum(['assistant', 'user']), text: z.string().max(1100) })).max(6),
  name: z.string().max(60),
  language: languages,
  context: z.string().max(1800).optional(),
  doc: z
    .object({
      name: z.string().max(255),
      fields: z.array(z.object({ label: z.string().max(60), value: z.string().max(1000) })).max(8),
    })
    .optional(),
});
function origin(req: NextRequest) {
  const host = req.headers.get('host') || '';
  if (isCloud()) {
    const base = process.env.KN_ORIGIN!;
    if (host !== new URL(base).host) throw new DisplayError('Unknown application host.', 403);
    return base;
  }
  if (!/^(127\.0\.0\.1|localhost):[0-9]{2,5}$/.test(host))
    throw new DisplayError('The personal server only runs on localhost.', 403);
  return 'http://' + host;
}
function info(s: Session): Connection & { account?: string } {
  const googleOn = google.signedIn(s.google);
  return {
    sarvam: !!process.env.SARVAM_API_KEY?.trim(),
    source: process.env.SARVAM_API_KEY?.trim() ? 'environment' : 'local',
    google: googleOn,
    account: googleOn ? s.google.sub : undefined,
    configured: google.googleReady(),
  };
}
const publicProfile = (p: Profile) => ({ state: p.state, name: p.name, admin: isAdmin(p.email) });
// Loads the account afresh so a change by the owner applies to the next request. A profile that cannot
// be read throws, which refuses the request.
async function checkAccount(action: string, req: NextRequest, s: Session, user: { id: string; email: string }) {
  const profile = await getProfile(user.id);
  // An owner who registered before being named in KN_ADMIN_EMAILS, or anyone left waiting from when approval
  // was on. Never undoes a disabled account.
  if (profile?.state === 'pending' && (isAdmin(user.email) || isReviewer(user.email) || !approvalOn())) {
    await setState(user.id, 'active');
    profile.state = 'active';
  }
  s.profile = profile;
  gate(action, profile);
  if (profile) {
    const version = req.headers.get('x-kn-app') || '';
    // Last seen is only for the owner's list: it neither delays nor fails the request.
    touch(user.id, /^[\w.-]{1,20}$/.test(version) ? version : null).catch(() => {});
  }
  return profile;
}
async function register(user: { id: string; email: string }, input: unknown) {
  try {
    return await createProfile(user, input);
  } catch (err) {
    // A double submit: the first one already created it.
    const made = err instanceof DisplayError && err.status === 409 ? await getProfile(user.id) : undefined;
    if (!made) throw err;
    return made;
  }
}
// In both throttles the client is counted first, so a refused client cannot use up someone else's email limit.
function throttleCode(email: string, headers: Headers) {
  const client = clientKey(headers);
  const soon = new DisplayError('Too many codes requested. Wait a minute and try again.', 429);
  if (!(client ? allow('ip:' + client, 10, 3600000) : within(logins, 20))) throw soon;
  if (!allow('codes:' + email, 5, 3600000))
    throw new DisplayError('Too many codes requested for this email. Try again in an hour.', 429);
  // The same wait as Supabase's default. A request refused here sends nothing, so it is not one of the hour's five.
  if (!allow('code:' + email, 1, 60000)) {
    giveBack('codes:' + email);
    throw soon;
  }
}
function throttleLogin(email: string, headers: Headers) {
  const client = clientKey(headers);
  if ((client && !allow('tries:' + client, 20, 600000)) || !allow('try:' + email, 5, 600000))
    throw new DisplayError('Too many attempts. Wait 10 minutes, then request a new code.', 429);
}
// Renews a stored sign-in. Refreshes that fail are limited to 20 a minute, so made-up cookies cannot use up
// the 30 a minute Supabase allows this server by default. A place is taken first and returned on success:
// refreshes that work never use the limit up, and a held-up one can be tried again within a minute. Someone whose
// session is still held is counted alone, so other people's failures do not hold them up.
async function refresh(token: string, headers: Headers, known?: string) {
  const client = clientKey(headers);
  const who = 'refresh:' + (known ? 'user:' + known : client ? 'ip:' + client : 'all');
  if (!allow(who, 20, 60000)) throw signInDown();
  const signed = await refreshSession(token);
  giveBack(who);
  return signed;
}
const signInDown = () => new DisplayError('Sign-in is unavailable right now. Try again shortly.', 503);
async function handle(
  action: string,
  req: NextRequest,
  s: Session,
  base: string,
  remember: (s: Session, signed: Signed) => void,
) {
  const key = process.env.SARVAM_API_KEY?.trim() || '';
  const cloud = isCloud();
  if (action === 'bootstrap') {
    if (!cloud || !s.user) return { cloud };
    const profile = await checkAccount(action, req, s, s.user);
    return {
      cloud,
      user: { id: s.user.id, email: s.user.email },
      profile: profile && publicProfile(profile),
    };
  }
  if (cloud && action === 'code') {
    const body = codeInput.parse(await req.json());
    throttleCode(body.email, req.headers);
    // The reviewer account has a fixed code, so there is nothing to send.
    if (!isReviewer(body.email)) await sendCode(body);
    return { ok: true };
  }
  if (cloud && action === 'login') {
    const body = loginInput.parse(await req.json());
    throttleLogin(body.email, req.headers);
    const fixed = reviewer();
    if (fixed?.email === body.email) {
      // Both are six digits, so the comparison takes the same time whatever was typed.
      if (!timingSafeEqual(Buffer.from(body.token), Buffer.from(fixed.code)))
        throw new DisplayError('That code is wrong or has expired. Request a new one.', 401);
      const signed = await signInDirect(body.email);
      remember(s, signed);
      // A reviewer goes straight in: the account is made here instead of on the form that asks for a name.
      if (!(await getProfile(signed.id))) await register(signed, { name: 'Reviewer', phone: '' });
      return { ok: true };
    }
    remember(s, await verifyCode(body));
    return { ok: true };
  }
  if (action === 'logout') return { ok: true };
  if (cloud && action !== 'service' && (!s.user || req.headers.get('x-kn-user') !== s.user.id))
    throw new DisplayError('Session changed. Reload to sign in again.', 401);
  // The header is missing only on a provider's anonymous `service` call, which has no account to check.
  if (cloud && s.user && req.headers.get('x-kn-user') === s.user.id) {
    const profile = await checkAccount(action, req, s, s.user);
    if (action === 'register')
      return { profile: publicProfile(profile || (await register(s.user, await req.json()))) };
  }
  if (action === 'status') return info(s);
  if (action === 'surface') {
    // A ringing kalNahi call brings the app window to the front, like an incoming call on a desktop
    // messenger. Only the personal server on Windows can do this; elsewhere the call rings in its tab.
    if (cloud || process.platform !== 'win32') return { shown: false };
    limit(s.calls, 60);
    const shown = await new Promise<boolean>((resolve) =>
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/surface.ps1'],
        { timeout: 8000, windowsHide: true },
        (err, out) => resolve(!err && out.trim() === 'shown'),
      ),
    );
    return { shown };
  }
  if (cloud && action === 'workspace' && s.user) {
    limit(s.saves, 180);
    return workspace(s.user.id, await req.json());
  }
  if (cloud && !s.user) limit(anonymousCalls, 240);
  else limit(s.calls, 60);
  // Paid work for a signed-in user is recorded, and refused once the day's limit is reached. Local mode does neither.
  const payer = cloud ? s.user?.id : undefined;
  const atLimit = async () => !!payer && (await overLimit(s.profile!));
  const paid = async <T>(op: (typeof paidOps)[number], run: () => Promise<T>, pages?: number) => {
    if (await atLimit()) throw new DisplayError("Today's AI limit is reached. It resets at midnight.", 429);
    return metered(payer, op, run, pages);
  };
  if (action === 'talk') {
    // One turn of a kalNahi call: the spoken clip is optional because the AI speaks first.
    if (!key) throw new DisplayError('Connect Sarvam to talk with kalNahi.', 503);
    const form = await req.formData(),
      f = form.get('file');
    if (f !== null && (!(f instanceof File) || !f.size || f.size > 5 * 1024 * 1024))
      throw new DisplayError('The recording could not be used.');
    let data: unknown;
    try {
      data = JSON.parse(String(form.get('data') || 'null'));
    } catch {
      throw new DisplayError('Check your input or file and try again.');
    }
    const input = talkInput.parse(data);
    return paid('talk', () => talkTurn(key, input, f instanceof File ? f : undefined));
  }
  if (action === 'transcribe' || action === 'document') {
    if (!key) throw new DisplayError('This service is currently unavailable.');
    const form = await req.formData(),
      f = form.get('file');
    if (!(f instanceof File) || !f.size || f.size > 5 * 1024 * 1024)
      throw new DisplayError('Select a file under 5 MB.');
    if (action === 'transcribe') return paid('transcribe', () => transcribe(key, f));
    const pages = payer ? pagesOf(new Uint8Array(await f.arrayBuffer()), f.type) : undefined;
    const job = await paid('document', () => startExtract(key, f), pages);
    s.jobs.add(job);
    return { job };
  }
  const body = await req.json();
  switch (action) {
    case 'connect-sarvam': {
      // The shared key is the owner's to test. A signed-in user only learns whether one is set.
      if (cloud) {
        if (!key) throw new DisplayError('Unable to connect to Sarvam.', 503);
        return info(s);
      }
      try {
        const reply = await sarvam(key, 'v2/chat/completions', {
          model: 'sarvam-105b',
          messages: [{ role: 'user', content: 'Reply OK.' }],
          max_tokens: 8,
          reasoning_effort: null,
        });
        if (!reply?.choices?.length) throw new Error();
        return info(s);
      } catch {
        throw new DisplayError('Unable to connect to Sarvam.', 503);
      }
    }
    case 'personal-speech': {
      const input = z.object({
        sample: z.string().min(1).max(1300000).regex(/^[A-Za-z0-9+/]+=*$/),
        text, language: z.enum(['en', 'hi']),
      }).parse(body);
      const response = await fetch('http://127.0.0.1:3212/speak', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input), signal: AbortSignal.timeout(180000),
      }).catch(() => { throw new DisplayError('Personal voice engine is unavailable. Start scripts/voice_server.py on the app server.', 503); });
      if (!response.ok) throw new DisplayError('Personal voice synthesis failed. Try a clear 3–30 second recording.', 502);
      return { audio: Buffer.from(await response.arrayBuffer()).toString('base64') };
    }
    case 'plan': {
      const data = planning.parse(body);
      if (!key) return { ...localPlan(data.text), engine: 'local' };
      if (await atLimit()) return { ...localPlan(data.text), engine: 'local', limited: true };
      return {
        ...(await metered(payer, 'plan', () =>
          reason(key, data.text, data.history, data, data.doc, data.context),
        )),
        engine: 'sarvam',
      };
    }
    case 'insight': {
      if (!key) throw new DisplayError('Connect Sarvam for an AI summary.', 503);
      const count = z.number().int().min(0).max(100000);
      const facts = z
        .object({
          total: count,
          done: count,
          rate: count.max(100),
          timed: count,
          bestHour: z.number().int().min(-1).max(23),
          bestHourCount: count,
          sameDay: count,
          postponed: count,
          repeat: count,
          streak: count,
          missed: count,
          kinds: z.array(z.object({ kind: z.enum(kinds), total: count, done: count }).strict()).max(kinds.length),
        })
        .strict()
        .parse(body.facts);
      const cfg = {
        name: z.string().max(60).parse(body.name),
        language: languages.parse(body.language),
      };
      return paid('insight', () => workingStyle(key, facts, cfg));
    }
    case 'improve': {
      if (!key) throw new DisplayError('Connect Sarvam to improve an email with AI.', 503);
      const mail = improveInput.parse(body);
      return paid('improve', () => improveMail(key, mail));
    }
    case 'speak': {
      const words = text.parse(body.text),
        language = languages.parse(body.language),
        style = z.enum(reminderStyles).optional().parse(body.style);
      return paid('speak', () => synthesize(key, words, language, voiceOf(style)));
    }
    case 'result': {
      const id = z.string().min(1).max(200).parse(body.job);
      if (!s.jobs.has(id)) throw new DisplayError('Document session expired.');
      return pollExtract(key, id);
    }
    case 'service': {
      const data = requestSchema.parse(body);
      // Anyone else, signed in or not, can only use a provider link.
      const active = s.profile?.state === 'active';
      const owner = cloud && active && s.user && req.headers.get('x-kn-user') === s.user.id ? s.user.id : undefined;
      const beforeAccept = async (offer: Offer) => {
        const connected = google.signedIn(s.google);
        if (connected || body.checkGoogle || body.account) {
          if (!connected || body.account !== s.google.sub)
            throw new DisplayError('Google session changed. Reconnect and review this time.', 409);
          await google.free(s.google, {
            ...empty('event'),
            date: offer.date,
            time: offer.time,
            minutes: offer.minutes,
          });
        }
      };
      return cloud ? cloudProvider(data, owner, beforeAccept) : checkedLocalProvider(data, beforeAccept);
    }
    case 'google':
      return { url: google.begin(s.google, base) };
    case 'signout':
      s.google = {};
      return info(s);
    case 'write': {
      if (body.approved !== true || !google.signedIn(s.google) || body.account !== s.google.sub)
        throw new DisplayError('Check the Google account and approve this action again.', 403);
      const id = z.uuid().parse(body.id);
      const a = planSchema.shape.actions.element.parse(body.action);
      if (!['event', 'email'].includes(a.kind) || /[\r\n]/.test(a.title))
        throw new DisplayError('Invalid action.');
      const account = { ...s.google };
      return approvedWrite(s.user?.id, account.sub!, id, a, () =>
        a.kind === 'email' ? google.sendEmail(account, a) : google.publishEvent(account, a, id),
      );
    }
    case 'reply': {
      if (!google.signedIn(s.google) || body.account !== s.google.sub)
        throw new DisplayError('Connect the Google account that sent this email.', 403);
      const receipt = await sentReceipt(s.user?.id, z.uuid().parse(body.id));
      return { reply: await google.findReply(s.google, receipt) };
    }
    case 'admin':
      // For anyone else, and in local mode, this answers like an action that does not exist.
      if (cloud && s.user && isAdmin(s.user.email)) return admin(body, s.user.id);
    default:
      throw new DisplayError('No such action.', 404);
  }
}
// Single-instance pilot. Also configure per-client throttling at the HTTPS proxy.
const logins: number[] = [],
  anonymousCalls: number[] = [];
function within(calls: number[], maximum: number) {
  const now = Date.now();
  while (calls.length && calls[0] <= now - 60000) calls.shift();
  if (calls.length >= maximum) return false;
  calls.push(now);
  return true;
}
function limit(calls: number[], maximum: number) {
  if (!within(calls, maximum)) throw new DisplayError('Too many requests. Wait one minute and retry.', 429);
}
const month = 2592000;
type Params = { params: Promise<{ action: string }> };
export async function POST(req: NextRequest, { params }: Params) {
  // Set on refusals too: a refreshed sign-in has already used up the browser's old cookie.
  const cookies = new Map<string, { value: string; maxAge: number; secure: boolean }>();
  const res = await respond(req, params, cookies);
  for (const [name, { value, maxAge, secure }] of cookies)
    res.cookies.set(name, value, { httpOnly: true, sameSite: 'lax', secure, path: '/api', maxAge });
  return res;
}
async function respond(
  req: NextRequest,
  params: Params['params'],
  cookies: Map<string, { value: string; maxAge: number; secure: boolean }>,
) {
  try {
    const base = origin(req);
    if (req.headers.get('origin') !== base || req.headers.get('x-kalnahi') !== '1')
      throw new DisplayError('Use the local app.', 403);
    if (Number(req.headers.get('content-length')) > 5500000) throw new DisplayError('File too large.', 413);
    const { action } = await params;
    const now = Date.now();
    const cloud = isCloud();
    // An expired sign-in stays until it is idle, so a refresh can pick up its Google connection and jobs.
    // Until then `live` keeps it from being used.
    for (const [k, v] of sessions) if (now - v.updated > 4 * 3600000) sessions.delete(k);
    const live = (v?: Session) => (v && (!v.user || v.user.expires > now) ? v : undefined);
    let id = req.cookies.get('knsid')?.value || '';
    if (action === 'login') {
      if (!cloud) throw new DisplayError('Sign-in is disabled.', 404);
      limit(logins, 20);
    }
    const keep = (name: string, value: string, maxAge: number) =>
      cookies.set(name, { value, maxAge, secure: cloud });
    const remember = (session: Session, { refresh, ...user }: Signed) => {
      session.user = user;
      keep('knrt', refresh, month);
    };
    const create = (): Session => ({ updated: now, google: {}, jobs: new Set(), calls: [], saves: [] });
    const stored = cloud && !['login', 'logout'].includes(action) && !live(sessions.get(id))?.user && req.cookies.get('knrt')?.value;
    if (stored) {
      const expired = sessions.get(id);
      try {
        const signed = await refresh(stored, req.headers, expired?.user?.id);
        let session = expired;
        if (session?.user?.id !== signed.id) {
          session = create();
          // Share the counters with the user's other sessions, so refreshing cannot reset the request limits.
          const other = [...sessions.values()].find((v) => v.user?.id === signed.id);
          if (other) Object.assign(session, { calls: other.calls, saves: other.saves });
          sessions.delete(id);
          id = randomUUID();
        }
        remember(session!, signed);
        sessions.set(id, session!);
        keep('knsid', id, 3600);
      } catch (err) {
        // Only a refusal ends the stored sign-in, and the person continues signed out. It outlives an outage.
        if (!(err instanceof DisplayError) || err.status !== 401) throw signInDown();
        keep('knrt', '', 0);
      }
    }
    const old = live(sessions.get(id));
    const fresh = action === 'login' || !old;
    const s: Session = fresh ? create() : old!;
    s.updated = now;
    const data = await handle(action, req, s, base, remember);
    if (action === 'login' || action === 'logout') sessions.delete(id);
    if (action === 'logout') {
      keep('knsid', '', 0);
      if (cloud) keep('knrt', '', 0);
    } else if (!cloud || s.user) {
      if (fresh) {
        id = randomUUID();
        sessions.set(id, s);
      }
      keep('knsid', id, cloud ? 3600 : 14400);
    }
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const e =
      err instanceof DisplayError
        ? err
        : err instanceof z.ZodError
          ? new DisplayError('Check your input or file and try again.')
          : new DisplayError('The service could not be reached. Check your connection and retry.', 502);
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
}
export async function GET(req: NextRequest, { params }: Params) {
  if ((await params).action !== 'callback') return new Response(null, { status: 404 });
  try {
    const base = origin(req),
      s = sessions.get(req.cookies.get('knsid')?.value || '');
    const q = req.nextUrl.searchParams;
    if (!s || (isCloud() && (!s.user || s.user.expires <= Date.now())) || !q.get('code')) throw Error();
    await google.finish(s.google, q.get('code')!, q.get('state')!, base);
    return NextResponse.redirect(base + '/?google=connected');
  } catch {
    return new Response(null, { status: 303, headers: { Location: '/?google=failed' } });
  }
}
