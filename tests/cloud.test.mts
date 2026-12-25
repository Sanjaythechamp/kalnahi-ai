import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isCloud, signIn } from '../lib/cloud.ts';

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

test('sign-in only accepts a confirmed account and drops tokens from the session', async (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = { ...original, SUPABASE_URL: 'https://db.example.org', SUPABASE_ANON_KEY: 'client' };
  const credentials = { email: 'pilot@example.org', password: 'fictional' };
  const id = randomUUID();
  let confirmed = false;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://db.example.org/auth/v1/token?grant_type=password');
    assert.equal(new Headers(init.headers).get('apikey'), 'client');
    assert.deepEqual(JSON.parse(String(init.body)), credentials);
    return Response.json({
      user: { id, email: credentials.email, email_confirmed_at: confirmed ? new Date().toISOString() : null },
      expires_in: 7200,
      access_token: 'test',
      refresh_token: 'test',
    });
  });
  await assert.rejects(signIn(credentials));
  confirmed = true;
  const session = await signIn(credentials);
  assert.deepEqual(Object.keys(session).sort(), ['email', 'expires', 'id']);
  assert.equal(session.id, id);
  assert.ok(session.expires > Date.now() && session.expires <= Date.now() + 3600000);
});
