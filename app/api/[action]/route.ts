import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { localPlan, planSchema, empty, kinds, type Offer, type Connection } from '../../../lib/core';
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
import { isCloud, signIn, workspace } from '../../../lib/cloud';
import { checkedLocalProvider, cloudProvider, requestSchema } from '../../../lib/provider';
import * as google from '../../../lib/google';
import { talkInput, talkTurn } from '../../../lib/talkAgent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Session = {
  updated: number;
  google: google.Account;
  jobs: Set<string>;
  user?: { id: string; email: string; expires: number };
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
async function handle(action: string, req: NextRequest, s: Session, base: string) {
  const key = process.env.SARVAM_API_KEY?.trim() || '';
  const cloud = isCloud();
  if (action === 'bootstrap') return { cloud, user: s.user && { id: s.user.id, email: s.user.email } };
  if (cloud && action === 'login') {
    s.user = await signIn(await req.json());
    return { ok: true };
  }
  if (cloud && action !== 'service' && (!s.user || req.headers.get('x-kn-user') !== s.user.id))
    throw new DisplayError('Session changed. Reload to sign in again.', 401);
  if (action === 'logout') return { ok: true };
  if (action === 'status') return info(s);
  if (cloud && action === 'workspace' && s.user) {
    limit(s.saves, 180);
    return workspace(s.user.id, await req.json());
  }
  if (cloud && !s.user) limit(anonymousCalls, 240);
  else limit(s.calls, 60);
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
    return talkTurn(key, input, f instanceof File ? f : undefined);
  }
  if (action === 'transcribe' || action === 'document') {
    if (!key) throw new DisplayError('This service is currently unavailable.');
    const form = await req.formData(),
      f = form.get('file');
    if (!(f instanceof File) || !f.size || f.size > 5 * 1024 * 1024)
      throw new DisplayError('Select a file under 5 MB.');
    if (action === 'transcribe') return transcribe(key, f);
    const job = await startExtract(key, f);
    s.jobs.add(job);
    return { job };
  }
  const body = await req.json();
  switch (action) {
    case 'connect-sarvam': {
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
      return {
        ...(await reason(key, data.text, data.history, data, data.doc, data.context)),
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
      return workingStyle(key, facts, {
        name: z.string().max(60).parse(body.name),
        language: languages.parse(body.language),
      });
    }
    case 'speak':
      return synthesize(key, text.parse(body.text), languages.parse(body.language));
    case 'result': {
      const id = z.string().min(1).max(200).parse(body.job);
      if (!s.jobs.has(id)) throw new DisplayError('Document session expired.');
      return pollExtract(key, id);
    }
    case 'service': {
      const data = requestSchema.parse(body);
      const owner = cloud && s.user && req.headers.get('x-kn-user') === s.user.id ? s.user.id : undefined;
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
    default:
      throw new DisplayError('No such action.', 404);
  }
}
// Single-instance pilot. Also configure per-client throttling at the HTTPS proxy.
const logins: number[] = [],
  anonymousCalls: number[] = [];
function limit(calls: number[], maximum: number) {
  const now = Date.now();
  while (calls.length && calls[0] <= now - 60000) calls.shift();
  if (calls.length >= maximum) throw new DisplayError('Too many requests. Wait one minute and retry.', 429);
  calls.push(now);
}
type Params = { params: Promise<{ action: string }> };
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const base = origin(req);
    if (req.headers.get('origin') !== base || req.headers.get('x-kalnahi') !== '1')
      throw new DisplayError('Use the local app.', 403);
    if (Number(req.headers.get('content-length')) > 5500000) throw new DisplayError('File too large.', 413);
    const { action } = await params;
    const now = Date.now();
    const cloud = isCloud();
    for (const [k, v] of sessions)
      if (now - v.updated > 4 * 3600000 || (v.user && v.user.expires <= now)) sessions.delete(k);
    let id = req.cookies.get('knsid')?.value || '';
    if (action === 'login') {
      if (!cloud) throw new DisplayError('Sign-in is disabled.', 404);
      limit(logins, 20);
    }
    const old = sessions.get(id);
    const fresh = action === 'login' || !old;
    const s: Session = fresh ? { updated: now, google: {}, jobs: new Set(), calls: [], saves: [] } : old!;
    s.updated = now;
    const data = await handle(action, req, s, base);
    const res = NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
    if (action === 'login' || action === 'logout') sessions.delete(id);
    if (action === 'logout') {
      res.cookies.set('knsid', '', {
        path: '/api',
        maxAge: 0,
        httpOnly: true,
        secure: cloud,
        sameSite: 'lax',
      });
    } else if (!cloud || s.user) {
      if (fresh) {
        id = randomUUID();
        sessions.set(id, s);
      }
      res.cookies.set('knsid', id, {
        httpOnly: true,
        sameSite: 'lax',
        secure: cloud,
        path: '/api',
        maxAge: cloud ? 3600 : 14400,
      });
    }
    return res;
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
