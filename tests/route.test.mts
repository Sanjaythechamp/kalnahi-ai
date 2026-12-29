import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomUUID } from 'node:crypto';
import type { State } from '../lib/profile.ts';

// The route is written for Next's bundler, which finds files without their extension.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/server') return next('next/server.js', context);
    if (context.parentURL?.endsWith('/route.ts') && /^\.\.?\/.*\/[a-zA-Z]+$/.test(specifier))
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { NextRequest } = await import('next/server.js');
const { GET, POST } = await import('../app/api/[action]/route.ts');
type Held = { user?: { id: string; expires: number }; google: Record<string, unknown>; jobs: Set<string> };
const sessions = (globalThis as unknown as { kalNahiSessions: Map<string, Held> }).kalNahiSessions;

const origin = 'https://pilot.example.org';
const paid = ['plan', 'talk', 'transcribe', 'document', 'speak', 'insight', 'improve', 'result', 'connect-sarvam', 'personal-speech'];
type Row = { user_id: string; email: string; name: string; state: State } & Record<string, unknown>;

let clock = Date.now();
// A stand-in for Supabase. Any other address fails the test, so no paid call can slip through.
function cloud(t: TestContext, state?: State) {
  const original = process.env;
  t.after(() => {
    process.env = original;
    sessions.clear();
  });
  process.env = {
    ...original,
    KN_ORIGIN: origin,
    SUPABASE_URL: 'https://db.example.org',
    SUPABASE_ANON_KEY: 'client',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only',
    KN_ADMIN_EMAILS: '',
    KN_APPROVAL: 'on',
    KN_CLIENT_IP_HEADER: '',
    SARVAM_API_KEY: '',
  };
  // Each test starts hours after the last one, clear of its limits, and moves time with `wait`.
  clock += 4 * 3600000;
  t.mock.method(Date, 'now', () => clock);
  const id = randomUUID();
  const email = id + '@example.org';
  const db = {
    wait: (ms: number) => (clock += ms),
    id,
    email,
    token: 'r1',
    issued: 1,
    row: undefined as Row | undefined,
    authStatus: 0,
    profileStatus: 0,
    patchStatus: 0,
    hideOnce: false,
    usageStatus: 0,
    usage: [] as Record<string, unknown>[],
    // Answers calls to Sarvam in the tests that allow them.
    sarvam: undefined as ((path: string, init: RequestInit) => Response) | undefined,
    calls: [] as { path: string; method: string; body: Record<string, unknown> | undefined }[],
  };
  if (state) db.row = { user_id: id, email, name: 'Priya', state };
  t.mock.method(globalThis, 'fetch', async (address: string, init: RequestInit) => {
    const url = new URL(address);
    if (db.sarvam && url.host === 'api.sarvam.ai') return db.sarvam(url.pathname, init);
    assert.equal(url.host, 'db.example.org', 'unexpected call to ' + address);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    db.calls.push({ path: url.pathname, method: init.method!, body });
    if (url.pathname.startsWith('/auth/')) {
      if (db.authStatus) return Response.json({}, { status: db.authStatus });
      if (url.pathname.endsWith('/otp')) return Response.json({});
      if (url.pathname.endsWith('/admin/generate_link'))
        return Response.json({ action_link: 'https://db.example.org/x', email_otp: '123456' });
      if (url.pathname.endsWith('/verify') && body.token !== '123456') return Response.json({}, { status: 403 });
      if (url.pathname.endsWith('/token')) {
        if (body.refresh_token !== db.token) return Response.json({}, { status: 400 });
        db.token = 'r' + ++db.issued;
      }
      return Response.json({
        user: { id, email, email_confirmed_at: '2026-12-27T00:00:00Z' },
        expires_in: 3600,
        access_token: 'secret-access',
        refresh_token: db.token,
      });
    }
    if (url.pathname.endsWith('/kn_profiles')) {
      if (init.method === 'PATCH') {
        if (db.patchStatus) return Response.json({}, { status: db.patchStatus });
        return Response.json([Object.assign(db.row!, body)]);
      }
      if (db.profileStatus) return Response.json({}, { status: db.profileStatus });
      if (init.method === 'POST') {
        if (db.row) return Response.json({}, { status: 409 });
        db.row = body;
        return Response.json([db.row]);
      }
      if (db.hideOnce) {
        db.hideOnce = false;
        return Response.json([]);
      }
      return Response.json(db.row ? [db.row] : []);
    }
    if (url.pathname.endsWith('/kn_usage')) {
      if (db.usageStatus) return Response.json({}, { status: db.usageStatus });
      if (init.method === 'POST') db.usage.push(body);
      return Response.json(db.usage);
    }
    return Response.json([]);
  });
  return db;
}

function browser(base = origin) {
  const jar = new Map<string, string>();
  let user = '';
  return {
    jar,
    as: (id: string) => (user = id),
    async post(action: string, body: object | FormData = {}, headers: Record<string, string> = {}) {
      const req = new NextRequest(base + '/api/' + action, {
        method: 'POST',
        headers: {
          host: new URL(base).host,
          origin: base,
          'x-kalnahi': '1',
          'x-kn-user': user,
          ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
          cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '),
          ...headers,
        },
        body: body instanceof FormData ? body : JSON.stringify(body),
      });
      const res = await POST(req, { params: Promise.resolve({ action }) });
      for (const c of res.cookies.getAll())
        if (c.value) jar.set(c.name, c.value);
        else jar.delete(c.name);
      const text = await res.text();
      assert.doesNotMatch(text, /secret-access|refresh|"r\d+"/);
      return { status: res.status, data: JSON.parse(text), cookies: res.headers.getSetCookie() };
    },
  };
}
async function signedIn(db: ReturnType<typeof cloud>) {
  const b = browser();
  assert.equal((await b.post('login', { email: db.email, token: '123456' })).status, 200);
  b.as(db.id);
  return b;
}
const plan = { text: 'Buy milk tomorrow', history: [], name: 'Priya', language: 'English' };

const unavailable = { error: 'Sign-in is unavailable right now. Try again shortly.' };

test('signing in sets both cookies and returns no token', async (t) => {
  const db = cloud(t, 'active');
  const b = browser();
  const res = await b.post('login', { email: ' ' + db.email.toUpperCase(), token: '123456' });
  assert.deepEqual(res.data, { ok: true });
  const knrt = res.cookies.find((c) => c.startsWith('knrt='))!;
  assert.match(knrt, /^knrt=r1;/);
  for (const part of [/; Path=\/api(;|$)/i, /; HttpOnly/i, /; Secure/i, /; SameSite=lax/i, /; Max-Age=2592000(;|$)/i])
    assert.match(knrt, part);
  assert.doesNotMatch(JSON.stringify([...sessions.values()].map((s) => s.user)), /r1|refresh/);
  assert.deepEqual((await b.post('bootstrap')).data, {
    cloud: true,
    user: { id: db.id, email: db.email },
    profile: { state: 'active', name: 'Priya', admin: false },
  });
});

test('a wrong code signs nobody in', async (t) => {
  const db = cloud(t, 'active');
  const res = await browser().post('login', { email: db.email, token: '000000' });
  assert.equal(res.status, 401);
  assert.equal(res.data.error, 'That code is wrong or has expired. Request a new one.');
  assert.deepEqual(res.cookies, []);
});

test('the reviewer account signs in with its fixed code, with no email, form or approval', async (t) => {
  const db = cloud(t);
  process.env.KN_REVIEW_EMAIL = db.email.toUpperCase();
  process.env.KN_REVIEW_CODE = '482913';
  const b = browser();
  assert.deepEqual((await b.post('code', { email: db.email })).data, { ok: true });
  assert.equal(db.calls.length, 0);
  // The code Supabase would accept for anyone else is not the reviewer's code.
  assert.equal((await b.post('login', { email: db.email, token: '123456' })).status, 401);
  assert.equal(db.calls.length, 0);
  assert.deepEqual((await b.post('login', { email: db.email, token: '482913' })).data, { ok: true });
  assert.deepEqual(db.calls[0], { path: '/auth/v1/admin/generate_link', method: 'POST', body: { type: 'magiclink', email: db.email } });
  b.as(db.id);
  assert.deepEqual((await b.post('bootstrap')).data, {
    cloud: true,
    user: { id: db.id, email: db.email },
    profile: { state: 'active', name: 'Reviewer', admin: false },
  });
  assert.equal((await b.post('status')).status, 200);
  // Signing in again keeps the account that is already there.
  assert.equal((await browser().post('login', { email: db.email, token: '482913' })).status, 200);
  assert.equal(db.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/kn_profiles')).length, 1);
});

test('the fixed code works for the reviewer address only, and only when both settings are valid', async (t) => {
  const db = cloud(t, 'active');
  process.env.KN_REVIEW_EMAIL = 'reviewer@example.org';
  process.env.KN_REVIEW_CODE = '482913';
  assert.equal((await browser().post('login', { email: db.email, token: '482913' })).status, 401);
  // A code that is not six digits, or an owner's address, turns the reviewer account off.
  process.env.KN_REVIEW_EMAIL = db.email;
  process.env.KN_REVIEW_CODE = '4829';
  db.wait(600001);
  assert.equal((await browser().post('login', { email: db.email, token: '482913' })).status, 401);
  process.env.KN_REVIEW_CODE = '482913';
  process.env.KN_ADMIN_EMAILS = db.email;
  assert.equal((await browser().post('login', { email: db.email, token: '482913' })).status, 401);
  assert.equal(db.calls.filter((c) => c.path.endsWith('/generate_link')).length, 0);
});

test('a reviewer sign-in that Supabase cannot complete is an outage, not a wrong code', async (t) => {
  const db = cloud(t);
  process.env.KN_REVIEW_EMAIL = db.email;
  process.env.KN_REVIEW_CODE = '482913';
  db.authStatus = 403;
  const res = await browser().post('login', { email: db.email, token: '482913' });
  assert.equal(res.status, 503);
  assert.deepEqual(res.data, unavailable);
  assert.deepEqual(res.cookies, []);
});

test('pending, disabled and unregistered users reach nothing paid and no workspace', async (t) => {
  for (const [state, message] of [
    ['pending', 'Your account is waiting for approval.'],
    ['disabled', 'This account has been turned off.'],
    [undefined, 'Finish creating your account.'],
  ] as const) {
    await t.test(state || 'no profile', async (t) => {
      const db = cloud(t, state);
      process.env.SARVAM_API_KEY = 'paid';
      const b = await signedIn(db);
      for (const action of [...paid, 'workspace', 'status', 'google', 'write']) {
        const res = await b.post(action, { ...plan, op: 'read' });
        assert.equal(res.status, 403, action);
        assert.equal(res.data.error, message);
      }
      assert.ok(!db.calls.some((c) => c.path.endsWith('/kn_workspaces')));
      // A provider link stays open to them, but only an approved account may ask for a service.
      const res = await b.post('service', { op: 'create', title: 'RO service' });
      assert.deepEqual([res.status, res.data.error], [401, 'Sign in to request a service.']);
      assert.ok(!db.calls.some((c) => c.path.endsWith('/kn_requests')));
    });
  }
});

test('an active account can request a service', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  await b.post('service', { op: 'create', title: 'RO service' });
  assert.equal(db.calls.find((c) => c.path.endsWith('/kn_requests'))?.body?.user_id, db.id);
});

test('a signed-out caller reaches nothing paid and creates nothing', async (t) => {
  const db = cloud(t, 'active');
  process.env.SARVAM_API_KEY = 'paid';
  const b = browser();
  for (const claimed of ['', db.id]) {
    b.as(claimed);
    for (const action of [...paid, 'workspace', 'status', 'register', 'google', 'write'])
      assert.equal((await b.post(action, { ...plan, op: 'read' })).status, 401, action);
    assert.equal((await b.post('service', { op: 'create', title: 'RO service' })).status, 401);
  }
  assert.deepEqual(db.calls, []);
});

test('disabling an account stops its next request', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  assert.equal((await b.post('plan', plan)).status, 200);
  db.row!.state = 'disabled';
  assert.equal((await b.post('plan', plan)).status, 403);
});

test('an unreadable profile refuses the request but never blocks signing out', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  db.profileStatus = 500;
  for (const action of ['plan', 'workspace', 'bootstrap', 'register'])
    assert.equal((await b.post(action, plan)).status, 503, action);
  assert.equal((await b.post('logout')).status, 200);
  assert.equal(b.jar.size, 0);
});

test('a failed last-seen write does not fail the request', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  db.patchStatus = 500;
  assert.equal((await b.post('plan', plan, { 'x-kn-app': '1.0.3' })).status, 200);
  assert.equal(db.calls.find((c) => c.method === 'PATCH')?.body?.app_version, '1.0.3');
});

test('an odd app version is recorded as unknown', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  await b.post('plan', plan, { 'x-kn-app': '<b>1</b>' });
  assert.equal(db.calls.find((c) => c.method === 'PATCH')?.body?.app_version, null);
});

test('a stored sign-in rebuilds a lost session and rotates the cookie', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  sessions.clear();
  const res = await b.post('plan', plan);
  assert.equal(res.status, 200);
  assert.equal(b.jar.get('knrt'), 'r2');
  assert.ok(sessions.has(b.jar.get('knsid')!));
  [...sessions.values()][0].user!.expires = Date.now() - 1;
  assert.equal((await b.post('plan', plan)).status, 200);
  assert.equal(b.jar.get('knrt'), 'r3');
});

test('the rotated cookie and session survive a refused request', async (t) => {
  const db = cloud(t, 'pending');
  const b = await signedIn(db);
  sessions.clear();
  assert.equal((await b.post('plan', plan)).status, 403);
  assert.equal(b.jar.get('knrt'), 'r2');
  assert.equal((await b.post('bootstrap')).data.profile.state, 'pending');
  assert.equal(b.jar.get('knrt'), 'r2');
});

test('a refreshed session still needs the matching user header', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  sessions.clear();
  b.as(randomUUID());
  assert.equal((await b.post('plan', plan)).status, 401);
});

test('a rejected stored sign-in is cleared and the user continues signed out', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  sessions.clear();
  db.token = 'elsewhere';
  const res = await b.post('bootstrap');
  assert.equal(res.status, 200);
  assert.deepEqual(res.data, { cloud: true });
  const cleared = res.cookies.find((c) => c.startsWith('knrt='))!;
  assert.match(cleared, /^knrt=;.*Max-Age=0/i);
  assert.match(cleared, /Path=\/api/i);
  assert.equal(b.jar.has('knrt'), false);
  assert.equal(db.calls.filter((c) => c.path.endsWith('/token')).length, 1);
});

test('an outage while refreshing grants nothing and keeps the stored sign-in', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  sessions.clear();
  // 401 is what Supabase answers when the project's own API key is wrong.
  for (db.authStatus of [500, 401])
    for (const action of ['bootstrap', 'plan', 'workspace']) {
      const res = await b.post(action, plan);
      assert.deepEqual([res.status, res.data, res.cookies], [503, unavailable, []], action);
    }
  assert.equal(b.jar.get('knrt'), 'r1');
  db.authStatus = 0;
  assert.equal((await b.post('plan', plan)).status, 200);
});

const refreshes = (db: ReturnType<typeof cloud>) => db.calls.filter((c) => c.path.endsWith('/token')).length;
test('made-up stored sign-ins stop reaching Supabase, for a minute at most', async (t) => {
  const db = cloud(t, 'active');
  const real = await signedIn(db);
  sessions.clear();
  const flood = async () => {
    for (let i = 0; i < 30; i++) {
      const b = browser();
      b.jar.set('knrt', 'made-up-' + i);
      const res = await b.post('bootstrap');
      assert.deepEqual([res.status, b.jar.has('knrt')], i < 20 ? [200, false] : [503, true]);
      if (i >= 20) assert.deepEqual(res.data, unavailable);
    }
  };
  await flood();
  assert.equal(refreshes(db), 20);
  // With no client address the allowance is shared, so a real sign-in waits too, but is not lost.
  assert.equal((await real.post('plan', plan)).status, 503);
  assert.equal(real.jar.get('knrt'), 'r1');
  db.wait(60001);
  assert.equal((await real.post('plan', plan)).status, 200);
});

test('someone the server still remembers is not held up by made-up sign-ins', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  db.wait(3600001);
  for (let i = 0; i < 25; i++) {
    const bad = browser();
    bad.jar.set('knrt', 'made-up-' + i);
    await bad.post('bootstrap');
  }
  assert.equal((await b.post('plan', plan)).status, 200);
});

test('failed refreshes are counted per client address when the header is named', async (t) => {
  const db = cloud(t, 'active');
  process.env.KN_CLIENT_IP_HEADER = 'x-client';
  const real = await signedIn(db);
  sessions.clear();
  for (let i = 0; i < 25; i++) {
    const b = browser();
    b.jar.set('knrt', 'made-up-' + i);
    await b.post('bootstrap', {}, { 'x-client': '203.0.113.40' });
  }
  assert.equal(refreshes(db), 20);
  assert.equal((await real.post('plan', plan, { 'x-client': '203.0.113.41' })).status, 200);
});

test('refreshes that succeed are never counted', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  for (let i = 0; i < 40; i++) {
    sessions.clear();
    assert.equal((await b.post('bootstrap')).status, 200);
  }
});

test('refreshing repeatedly does not reset the request limit', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  let refused = 0;
  for (let i = 0; i < 65; i++) {
    b.jar.delete('knsid');
    if ((await b.post('plan', plan)).status === 429) refused++;
  }
  assert.equal(refused, 5);
});

test('an expired session keeps its Google connection and jobs for the same user', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  const held = sessions.get(b.jar.get('knsid')!)!;
  held.google.sub = 'g1';
  held.jobs.add('job1');
  db.wait(3600001);
  // Other people's requests must not throw it away either.
  await browser().post('bootstrap');
  assert.equal((await b.post('plan', plan)).status, 200);
  const now = sessions.get(b.jar.get('knsid')!)!;
  assert.equal(now.google.sub, 'g1');
  assert.ok(now.jobs.has('job1'));
  assert.ok(now.user!.expires > Date.now());
});

test('an expired session gives nothing to a different user', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  const held = sessions.get(b.jar.get('knsid')!)!;
  held.user!.id = randomUUID();
  held.google.sub = 'g1';
  held.jobs.add('job1');
  db.wait(3600001);
  assert.equal((await b.post('plan', plan)).status, 200);
  const now = sessions.get(b.jar.get('knsid')!)!;
  assert.equal(now.user!.id, db.id);
  assert.deepEqual(now.google, {});
  assert.equal(now.jobs.size, 0);
});

test('an expired session cannot be used without a successful refresh', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  const held = sessions.get(b.jar.get('knsid')!)!;
  held.google.sub = 'g1';
  db.wait(3600001);
  db.authStatus = 500;
  assert.equal((await b.post('plan', plan)).status, 503);
  assert.deepEqual((await b.post('bootstrap')).data, unavailable);
  const callback = new NextRequest(origin + '/api/callback?code=c&state=s', {
    headers: { host: new URL(origin).host, cookie: 'knsid=' + b.jar.get('knsid') },
  });
  const res = await GET(callback, { params: Promise.resolve({ action: 'callback' }) });
  assert.equal(res.headers.get('location'), '/?google=failed');
  // The connection is still there once Supabase answers again.
  db.authStatus = 0;
  assert.equal((await b.post('plan', plan)).status, 200);
  assert.equal(sessions.get(b.jar.get('knsid')!)!.google.sub, 'g1');
  // With no stored sign-in at all, the expired session is worth nothing.
  db.wait(3600001);
  b.jar.delete('knrt');
  assert.equal((await b.post('plan', plan)).status, 401);
});

test('signing out works with a different user header', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  b.as(randomUUID());
  const res = await b.post('logout');
  assert.equal(res.status, 200);
  assert.deepEqual(res.data, { ok: true });
  assert.equal(b.jar.size, 0);
  assert.equal(sessions.size, 0);
});

test('signing out works when the session expired and cannot be refreshed', async (t) => {
  for (const status of [400, 500]) {
    const db = cloud(t, 'active');
    const b = await signedIn(db);
    db.wait(3600001);
    db.authStatus = status;
    const res = await b.post('logout');
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { ok: true });
    assert.equal(b.jar.size, 0);
    assert.equal(sessions.size, 0);
    t.mock.restoreAll();
  }
});

test('signing out clears both cookies, also when the sign-in cannot be refreshed', async (t) => {
  const db = cloud(t, 'active');
  const b = await signedIn(db);
  assert.equal((await b.post('logout')).status, 200);
  assert.equal(b.jar.size, 0);
  assert.equal(sessions.size, 0);
  const again = await signedIn(db);
  sessions.clear();
  db.authStatus = 500;
  await again.post('logout');
  assert.equal(again.jar.has('knrt'), false);
});

test('register creates a pending profile once and repeats return the same one', async (t) => {
  const db = cloud(t);
  assert.equal((await browser().post('register', { name: 'Priya', phone: '' })).status, 401);
  const b = await signedIn(db);
  assert.deepEqual((await b.post('bootstrap')).data, { cloud: true, user: { id: db.id, email: db.email } });
  const made = { profile: { state: 'pending', name: 'Priya', admin: false } };
  assert.deepEqual((await b.post('register', { name: 'Priya', phone: '' })).data, made);
  assert.deepEqual((await b.post('register', { name: 'Other', phone: '' })).data, made);
  // Both submits looked before either had written: the second insert is refused with a 409.
  db.hideOnce = true;
  assert.deepEqual((await b.post('register', { name: 'Other', phone: '' })).data, made);
  assert.equal(db.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/kn_profiles')).length, 2);
});

test('code requests are throttled per email address whatever its case', async (t) => {
  const db = cloud(t);
  const b = browser();
  assert.deepEqual((await b.post('code', { email: db.email })).data, { ok: true });
  const res = await b.post('code', { email: ' ' + db.email.toUpperCase() });
  assert.equal(res.status, 429);
  assert.equal(res.data.error, 'Too many codes requested. Wait a minute and try again.');
  assert.equal(db.calls.length, 1);
  db.wait(59000);
  assert.equal((await b.post('code', { email: db.email })).status, 429);
  db.wait(1001);
  assert.equal((await b.post('code', { email: db.email })).status, 200);
});

test('the sixth code in an hour is refused with its own wording', async (t) => {
  const db = cloud(t);
  const b = browser();
  for (let i = 0; i < 5; i++) {
    assert.equal((await b.post('code', { email: db.email })).status, 200);
    // Refused for the wait only, so it must not use up the hourly allowance.
    assert.equal((await b.post('code', { email: db.email })).status, 429);
    db.wait(60001);
  }
  for (let i = 0; i < 2; i++) {
    const res = await b.post('code', { email: db.email });
    assert.equal(res.status, 429);
    assert.equal(res.data.error, 'Too many codes requested for this email. Try again in an hour.');
  }
  assert.equal(db.calls.length, 5);
  db.wait(3600000);
  assert.equal((await b.post('code', { email: db.email })).status, 200);
});

test('code requests are throttled per client address when the header is named', async (t) => {
  const db = cloud(t);
  process.env.KN_CLIENT_IP_HEADER = 'x-client';
  const b = browser();
  const send = (client: string) => b.post('code', { email: randomUUID() + '@example.org' }, { 'x-client': client });
  for (let i = 0; i < 10; i++) assert.equal((await send('203.0.113.9')).status, 200);
  assert.equal((await send('203.0.113.9')).status, 429);
  assert.equal((await send('203.0.113.10')).status, 200);
  assert.equal(db.calls.length, 11);
});

test('a refused client does not use up an email allowance for codes', async (t) => {
  const db = cloud(t);
  process.env.KN_CLIENT_IP_HEADER = 'x-client';
  const b = browser();
  const send = (email: string, client: string) => b.post('code', { email }, { 'x-client': client });
  for (let i = 0; i < 10; i++) await send(randomUUID() + '@example.org', '203.0.113.20');
  assert.equal((await send(db.email, '203.0.113.20')).status, 429);
  assert.equal((await send(db.email, '203.0.113.21')).status, 200);
});

test('a code request refused by the shared limit does not use up an email allowance', async (t) => {
  const db = cloud(t);
  const b = browser();
  for (let i = 0; i < 20; i++) await b.post('code', { email: randomUUID() + '@example.org' });
  db.wait(35000);
  const res = await b.post('code', { email: db.email });
  assert.equal(res.status, 429);
  assert.equal(res.data.error, 'Too many codes requested. Wait a minute and try again.');
  db.wait(26000);
  assert.equal((await b.post('code', { email: db.email })).status, 200);
});

const tooMany = 'Too many attempts. Wait 10 minutes, then request a new code.';
test('the sixth sign-in attempt for one email is refused without calling Supabase', async (t) => {
  const db = cloud(t, 'active');
  const b = browser();
  for (let i = 0; i < 5; i++)
    assert.equal((await b.post('login', { email: db.email, token: '000000' })).status, 401);
  const res = await b.post('login', { email: ' ' + db.email.toUpperCase(), token: '123456' });
  assert.equal(res.status, 429);
  assert.equal(res.data.error, tooMany);
  assert.equal(db.calls.length, 5);
  assert.equal((await b.post('login', { email: 'x' + db.email, token: '123456' })).status, 200);
  db.wait(600001);
  assert.equal((await b.post('login', { email: db.email, token: '123456' })).status, 200);
});

test('sign-in attempts are limited per client before they count against an email', async (t) => {
  const db = cloud(t, 'active');
  process.env.KN_CLIENT_IP_HEADER = 'x-client';
  const b = browser();
  const attempt = (email: string, client: string, token = '000000') =>
    b.post('login', { email, token }, { 'x-client': client });
  for (let i = 0; i < 20; i++) assert.equal((await attempt(i + db.email, '203.0.113.30')).status, 401);
  db.wait(61000);
  for (let i = 0; i < 6; i++) {
    const res = await attempt(db.email, '203.0.113.30');
    assert.equal(res.status, 429);
    assert.equal(res.data.error, tooMany);
  }
  assert.equal(db.calls.length, 20);
  assert.equal((await attempt(db.email, '203.0.113.31', '123456')).status, 200);
});

test('a provider link works without signing in and without a profile lookup', async (t) => {
  const db = cloud(t);
  const res = await browser().post('service', {});
  assert.equal(res.status, 400);
  assert.equal(res.data.error, 'Check your input or file and try again.');
  assert.equal(db.calls.length, 0);
});

const limited = "Today's AI limit is reached. It resets at midnight.";
const answer = (content: object) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { total_tokens: 4000 } });
const clip = (type = 'audio/webm') => {
  const form = new FormData();
  form.append('file', new File(['sound'], 'clip', { type }));
  return form;
};
const counts = { total: 1, done: 1, rate: 100, timed: 1, bestHour: 9, bestHourCount: 1, sameDay: 1, postponed: 0, repeat: 0, streak: 1, missed: 0, kinds: [] };
const talking = () => {
  const form = clip();
  form.append('data', JSON.stringify({ others: [], turns: [], name: 'Priya', language: 'English', speech: true }));
  return form;
};
const paidCalls: [string, () => object | FormData][] = [
  ['plan', () => plan],
  ['insight', () => ({ facts: counts, name: 'Priya', language: 'English' })],
  ['speak', () => ({ text: 'Hello', language: 'English' })],
  ['transcribe', () => clip()],
  ['document', () => clip('application/pdf')],
  ['talk', talking],
];
function replies(path: string, init: RequestInit) {
  if (path === '/speech-to-text') return Response.json({ transcript: 'private words', language_code: 'en-IN' });
  if (path === '/text-to-speech') return Response.json({ audios: ['UklGRg=='] });
  if (path.startsWith('/doc-ai/')) return Response.json({ job_id: 'job1' });
  const name = JSON.parse(String(init.body)).response_format.json_schema.name;
  if (name === 'kalnahi_style') return answer({ text: 'Private.' });
  if (name === 'kalnahi_call') return answer({ note: '', say: 'Private.', changes: [], actions: [], end: false });
  return answer({ reply: 'Private.', actions: [] });
}

test('each paid action records one row of sizes and cost, never content', async (t) => {
  const db = cloud(t, 'active');
  db.row!.daily_limit_paise = 2500;
  db.sarvam = replies;
  process.env.SARVAM_API_KEY = 'paid';
  const b = await signedIn(db);
  for (const [action, body] of paidCalls) {
    const res = await b.post(action, body());
    assert.equal(res.status, 200, action + ' ' + res.data.error);
    const row = db.usage.at(-1)!;
    assert.equal(row.op, action);
    assert.deepEqual(Object.keys(row).sort(), ['cost_paise', 'ok', 'op', 'status', 'units', 'user_id']);
    assert.equal(row.user_id, db.id);
    assert.ok(Number(row.cost_paise) > 0, action);
  }
  assert.equal(db.usage.length, paidCalls.length);
});

test('a PDF is charged for each of its pages', async (t) => {
  const db = cloud(t, 'active');
  db.row!.daily_limit_paise = 2500;
  db.sarvam = replies;
  process.env.SARVAM_API_KEY = 'paid';
  const b = await signedIn(db);
  const form = new FormData();
  const pdf = '<</Type /Pages>> <</Type /Page>> <</Type /Page>> <</Type /Page>>';
  form.append('file', new File([pdf], 'plan.pdf', { type: 'application/pdf' }));
  assert.equal((await b.post('document', form)).status, 200);
  assert.equal(db.usage[0].units, 3);
  assert.equal(db.usage[0].cost_paise, 300);
});

test('a PDF uploaded as an image is still charged for each of its pages', async (t) => {
  const db = cloud(t, 'active');
  db.row!.daily_limit_paise = 2500;
  db.sarvam = replies;
  process.env.SARVAM_API_KEY = 'paid';
  const b = await signedIn(db);
  const form = new FormData();
  const pdf = '%PDF-1.4 <</Type /Pages>> <</Type /Page>> <</Type /Page>> <</Type /Page>>';
  form.append('file', new File([pdf], 'photo.png', { type: 'image/png' }));
  assert.equal((await b.post('document', form)).status, 200);
  assert.equal(db.usage[0].units, 3);
  assert.equal(db.usage[0].cost_paise, 300);
});

test('cloud mode checks the Sarvam connection without a paid call', async (t) => {
  const db = cloud(t, 'active');
  db.sarvam = () => assert.fail('no paid call');
  const b = await signedIn(db);
  const missing = await b.post('connect-sarvam');
  assert.equal(missing.status, 503);
  assert.equal(missing.data.error, 'Unable to connect to Sarvam.');
  process.env.SARVAM_API_KEY = 'paid';
  const res = await b.post('connect-sarvam');
  assert.equal(res.status, 200);
  assert.equal(res.data.sarvam, true);
});

test('at the daily limit a plan uses the basic planner and other paid actions are refused', async (t) => {
  const db = cloud(t, 'active');
  db.row!.daily_limit_paise = 100;
  db.usage.push({ ok: true, cost_paise: 100 });
  db.sarvam = () => assert.fail('no paid call');
  process.env.SARVAM_API_KEY = 'paid';
  const b = await signedIn(db);
  for (const [action, body] of paidCalls) {
    const res = await b.post(action, body());
    if (action === 'plan') {
      assert.equal(res.status, 200);
      assert.equal(res.data.engine, 'local');
      assert.equal(res.data.limited, true);
      assert.equal(res.data.actions.length, 1);
    } else {
      assert.equal(res.status, 429, action);
      assert.equal(res.data.error, limited);
    }
  }
  assert.equal(db.usage.length, 1);
  // Raising the limit applies to the next request.
  db.row!.daily_limit_paise = 2500;
  db.sarvam = replies;
  assert.equal((await b.post('plan', plan)).data.engine, 'sarvam');
});

test('paid actions are refused while the spend cannot be read', async (t) => {
  const db = cloud(t, 'active');
  db.row!.daily_limit_paise = 2500;
  db.usageStatus = 500;
  db.sarvam = () => assert.fail('no paid call');
  process.env.SARVAM_API_KEY = 'paid';
  const b = await signedIn(db);
  for (const [action, body] of paidCalls) {
    const res = await b.post(action, body());
    assert.equal(res.status, 503, action);
    assert.equal(res.data.error, 'Usage could not be checked. Try again shortly.');
  }
});

test('local mode uses no account, profile, throttle or stored sign-in', async (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
    sessions.clear();
  });
  process.env = {
    ...original,
    KN_ORIGIN: '',
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    SARVAM_API_KEY: '',
  };
  const calls = t.mock.method(globalThis, 'fetch', async () => assert.fail('no network'));
  const b = browser('http://127.0.0.1:3210');
  b.jar.set('knrt', 'left-over');
  assert.deepEqual((await b.post('bootstrap')).data, { cloud: false });
  const res = await b.post('plan', plan);
  assert.equal(res.status, 200);
  assert.ok(!res.cookies.some((c) => c.startsWith('knrt=')));
  for (const action of ['code', 'login', 'register']) assert.equal((await b.post(action)).status, 404);
  assert.equal(b.jar.get('knrt'), 'left-over');
  assert.equal(calls.mock.callCount(), 0);
});

test('a paid call in local mode reads and writes no usage', async (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
    sessions.clear();
  });
  process.env = {
    ...original,
    KN_ORIGIN: '',
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    SARVAM_API_KEY: 'own-key',
  };
  const hosts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (address: string, init: RequestInit) => {
    const url = new URL(address);
    hosts.push(url.host);
    return replies(url.pathname, init);
  });
  const res = await browser('http://127.0.0.1:3210').post('plan', plan);
  assert.equal(res.data.engine, 'sarvam');
  assert.equal(res.data.limited, undefined);
  assert.deepEqual(hosts, ['api.sarvam.ai']);
});

const adminOps = (user: string) => [
  { op: 'users' },
  { op: 'usage' },
  { op: 'errors' },
  { op: 'approve', user },
  { op: 'enable', user },
  { op: 'disable', user },
  { op: 'limit', user, paise: 100 },
];
// Last seen is the only thing an ordinary request may change.
const changes = (db: ReturnType<typeof cloud>) =>
  db.calls.filter((c) => c.method === 'PATCH' && !('last_seen' in c.body!));

test('admin answers everyone but the owner exactly like an unknown action', async (t) => {
  for (const state of ['active', 'pending', 'disabled', undefined] as const) {
    await t.test(state || 'no profile', async (t) => {
      const db = cloud(t, state);
      process.env.KN_ADMIN_EMAILS = 'owner@example.org';
      const b = await signedIn(db);
      for (const body of adminOps(db.id)) {
        // Claiming to be the owner in the request changes nothing.
        const res = await b.post('admin', { ...body, email: 'owner@example.org', admin: true });
        const unknown = await b.post('no-such-action', body);
        assert.deepEqual([res.status, res.data], [unknown.status, unknown.data], body.op);
        if (state === 'active') assert.deepEqual([res.status, res.data], [404, { error: 'No such action.' }]);
      }
      assert.deepEqual(changes(db), []);
      assert.ok(!db.calls.some((c) => c.path.endsWith('/kn_usage')));
    });
  }
});

test('admin answers a signed-out caller exactly like an unknown action', async (t) => {
  const db = cloud(t, 'active');
  process.env.KN_ADMIN_EMAILS = db.email;
  const b = browser();
  for (const claimed of ['', db.id]) {
    b.as(claimed);
    for (const body of adminOps(db.id)) {
      const res = await b.post('admin', body);
      const unknown = await b.post('no-such-action', body);
      assert.equal(res.status, 401);
      assert.deepEqual([res.status, res.data], [unknown.status, unknown.data]);
    }
  }
  assert.deepEqual(db.calls, []);
});

test('the owner can read the lists and change an account', async (t) => {
  const db = cloud(t, 'active');
  process.env.KN_ADMIN_EMAILS = ' ' + db.email.toUpperCase();
  const b = await signedIn(db);
  const { data } = await b.post('admin', { op: 'users' });
  assert.equal(data.users[0].email, db.email);
  assert.equal(data.users[0].admin, true);
  assert.deepEqual((await b.post('admin', { op: 'usage' })).data, { days: [] });
  assert.deepEqual((await b.post('admin', { op: 'errors' })).data, { errors: [] });
  assert.equal((await b.post('admin', { op: 'limit', user: db.id, paise: 0 })).status, 200);
  assert.deepEqual(changes(db).map((c) => c.body), [{ daily_limit_paise: 0 }]);
  const own = await b.post('admin', { op: 'disable', user: db.id });
  assert.deepEqual([own.status, own.data], [400, { error: 'An owner account cannot be turned off.' }]);
  // Also when the stored email is an old one that is no longer an owner's.
  db.row!.email = 'old@example.org';
  assert.equal((await b.post('admin', { op: 'disable', user: db.id })).status, 400);
  assert.equal(changes(db).length, 1);
  // Being removed from the owners' list applies to the next request.
  process.env.KN_ADMIN_EMAILS = '';
  assert.equal((await b.post('admin', { op: 'users' })).status, 404);
});

test('an owner left waiting is approved at the next check', async (t) => {
  for (const action of ['bootstrap', 'plan']) {
    await t.test(action, async (t) => {
      const db = cloud(t, 'pending');
      process.env.KN_ADMIN_EMAILS = db.email;
      const b = await signedIn(db);
      const res = await b.post(action, plan);
      assert.equal(res.status, 200);
      if (action === 'bootstrap') assert.deepEqual(res.data.profile, { state: 'active', name: 'Priya', admin: true });
      await b.post(action, plan);
      assert.deepEqual(changes(db).map((c) => c.body), [{ state: 'active' }]);
    });
  }
});

test('a disabled owner and other waiting accounts stay as they are', async (t) => {
  for (const [state, owner] of [['disabled', true], ['pending', false]] as const) {
    await t.test(state, async (t) => {
      const db = cloud(t, state);
      process.env.KN_ADMIN_EMAILS = owner ? db.email : 'owner@example.org';
      // Only the signed-in address counts, not the one stored in the profile.
      if (!owner) db.row!.email = 'owner@example.org';
      const b = await signedIn(db);
      assert.equal((await b.post('bootstrap')).data.profile.state, state);
      assert.equal((await b.post('plan', plan)).status, 403);
      assert.deepEqual(changes(db), []);
    });
  }
});

test('an owner whose approval cannot be saved is refused', async (t) => {
  const db = cloud(t, 'pending');
  process.env.KN_ADMIN_EMAILS = db.email;
  const b = await signedIn(db);
  db.patchStatus = 500;
  assert.equal((await b.post('plan', plan)).status, 503);
});

test('speak uses the voice of the chosen style', async (t) => {
  const db = cloud(t, 'active');
  db.row!.daily_limit_paise = 2500;
  process.env.SARVAM_API_KEY = 'paid';
  const speakers: unknown[] = [];
  db.sarvam = (path, init) => {
    speakers.push(JSON.parse(String(init.body)).speaker);
    return replies(path, init);
  };
  const b = await signedIn(db);
  const words = { text: 'Hello', language: 'English' };
  for (const style of ['Father', 'Friend', 'Mom', 'Girlfriend', undefined])
    assert.equal((await b.post('speak', { ...words, style })).status, 200);
  const [male, female] = ['sunny_en_social', 'aparna_en_companion'];
  assert.deepEqual(speakers, [male, male, female, female, female]);
  assert.equal((await b.post('speak', { ...words, style: 'Robot' })).status, 400);
  assert.equal(speakers.length, 5);
});

test('admin does not exist in local mode', async (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
    sessions.clear();
  });
  process.env = {
    ...original,
    KN_ORIGIN: '',
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    KN_ADMIN_EMAILS: 'owner@example.org',
  };
  const calls = t.mock.method(globalThis, 'fetch', async () => assert.fail('no network'));
  const b = browser('http://127.0.0.1:3210');
  for (const body of adminOps(randomUUID())) {
    const res = await b.post('admin', body);
    assert.deepEqual([res.status, res.data], [404, { error: 'No such action.' }]);
  }
  assert.equal(calls.mock.callCount(), 0);
});
