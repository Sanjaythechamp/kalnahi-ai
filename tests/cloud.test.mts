import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isCloud, refreshSession, sendCode, verifyCode } from '../lib/cloud.ts';

test('cloud mode requires complete HTTPS configuration and keeps the local default', (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = { ...original, KN_ORIGIN: '', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '' };
  assert.equal(isCloud(), false);
  process.env.KN_ORIGIN = 'https://pilot.example.org';
  assert.throws(isCloud, /incomplete/);
  process.env.SUPABASE_URL = 'http://database.example.org';
  process.env.SUPABASE_ANON_KEY = 'test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
  assert.throws(isCloud, /incomplete/);
  process.env.SUPABASE_URL = 'https://database.example.org';
  assert.equal(isCloud(), true);
});

type Call = { url: string; body: unknown };
function auth(t: TestContext, reply: () => Response) {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = { ...original, SUPABASE_URL: 'https://db.example.org', SUPABASE_ANON_KEY: 'client' };
  const calls: Call[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal);
    assert.equal(new Headers(init.headers).get('apikey'), 'client');
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return reply();
  });
  return calls;
}
const id = randomUUID();
const signed = (refresh: string, confirmed: string | null = new Date().toISOString()) =>
  Response.json({
    user: { id, email: 'Priya@Example.org', email_confirmed_at: confirmed },
    expires_in: 7200,
    access_token: 'a1',
    refresh_token: refresh,
  });
const wrongCode = { status: 401, message: 'That code is wrong or has expired. Request a new one.' };

test('sendCode posts a lower-cased email with create_user', async (t) => {
  const calls = auth(t, () => Response.json({}));
  assert.equal(await sendCode({ email: ' Priya@Example.org ' }), undefined);
  assert.deepEqual(calls, [
    { url: 'https://db.example.org/auth/v1/otp', body: { email: 'priya@example.org', create_user: true } },
  ]);
  await assert.rejects(sendCode({ email: 'not an email' }));
  assert.equal(calls.length, 1);
});

test('sendCode surfaces a Supabase rate limit as a 429 with the wait message', async (t) => {
  let status = 429;
  auth(t, () => Response.json({ msg: 'private detail' }, { status }));
  await assert.rejects(sendCode({ email: 'priya@example.org' }), {
    status: 429,
    message: 'Too many codes requested. Wait a minute and try again.',
  });
  status = 500;
  await assert.rejects(sendCode({ email: 'priya@example.org' }), { status: 503 });
});

test('verifyCode returns the user, a capped expiry and the refresh token', async (t) => {
  const calls = auth(t, () => signed('r1'));
  const session = await verifyCode({ email: ' Priya@Example.org', token: '123456' });
  assert.deepEqual(calls, [
    {
      url: 'https://db.example.org/auth/v1/verify',
      body: { type: 'email', email: 'priya@example.org', token: '123456' },
    },
  ]);
  assert.deepEqual(Object.keys(session).sort(), ['email', 'expires', 'id', 'refresh']);
  assert.equal(session.id, id);
  assert.equal(session.email, 'priya@example.org');
  assert.equal(session.refresh, 'r1');
  assert.ok(session.expires > Date.now() && session.expires <= Date.now() + 3600000);
});

test('verifyCode rejects a wrong code with the retry message', async (t) => {
  auth(t, () => Response.json({ error_code: 'otp_expired' }, { status: 403 }));
  await assert.rejects(verifyCode({ email: 'priya@example.org', token: '000000' }), wrongCode);
});

const outage = { status: 503, message: 'Sign-in is unavailable right now. Try again shortly.' };
test('verifyCode reports a wrong code only for the statuses that mean one', async (t) => {
  let status = 0;
  auth(t, () => Response.json({}, { status }));
  for (status of [400, 403, 422])
    await assert.rejects(verifyCode({ email: 'priya@example.org', token: '000000' }), wrongCode);
  // Supabase also answers 401 when the project's own API key is wrong.
  for (status of [401, 404, 408, 429, 500, 503])
    await assert.rejects(verifyCode({ email: 'priya@example.org', token: '000000' }), outage);
});

test('refreshSession reports a refusal only for the statuses that mean one', async (t) => {
  let status = 0;
  auth(t, () => Response.json({}, { status }));
  for (status of [400, 403, 422]) await assert.rejects(refreshSession('r1'), { status: 401 });
  for (status of [401, 404, 408, 429, 500, 503]) await assert.rejects(refreshSession('r1'), { status: 503 });
});

test('verifyCode refuses a reply without a confirmed email or a refresh token', async (t) => {
  let reply = () => signed('r1', null);
  auth(t, () => reply());
  await assert.rejects(verifyCode({ email: 'priya@example.org', token: '123456' }), { status: 503 });
  reply = () => signed('');
  await assert.rejects(verifyCode({ email: 'priya@example.org', token: '123456' }), { status: 503 });
});

test('verifyCode refuses a token that is not six digits without calling Supabase', async (t) => {
  const calls = auth(t, () => signed('r1'));
  for (const token of ['12345', '1234567', '12345a', '１２３４５６', '123456\n', 123456, undefined])
    await assert.rejects(verifyCode({ email: 'priya@example.org', token }));
  assert.equal(calls.length, 0);
});

test('refreshSession returns the rotated refresh token and fails closed', async (t) => {
  let reply = () => signed('r2');
  const calls = auth(t, () => reply());
  const session = await refreshSession('r1');
  assert.deepEqual(calls, [
    { url: 'https://db.example.org/auth/v1/token?grant_type=refresh_token', body: { refresh_token: 'r1' } },
  ]);
  assert.equal(session.id, id);
  assert.equal(session.refresh, 'r2');
  reply = () => Response.json({ error_code: 'refresh_token_already_used' }, { status: 400 });
  await assert.rejects(refreshSession('r1'), { status: 401 });
  // An outage is not a rejection: the stored sign-in may still be good.
  reply = () => Response.json({}, { status: 500 });
  await assert.rejects(refreshSession('r1'), { status: 503 });
});
