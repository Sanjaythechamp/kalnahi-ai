import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clientKey, gate } from '../lib/gate.ts';
import type { Profile, State } from '../lib/profile.ts';

const profile = (state: State): Profile => ({
  user_id: randomUUID(),
  email: 'priya@example.org',
  name: 'Priya',
  phone: '',
  state,
  daily_limit_paise: 2500,
  created_at: '2026-12-27T00:00:00Z',
  last_seen: null,
  app_version: null,
});
const open = ['bootstrap', 'code', 'login', 'logout', 'register', 'service'];
const closed = ['plan', 'talk', 'transcribe', 'document', 'speak', 'insight', 'result', 'workspace', 'status', 'new'];

test('gate lets only an active profile past the sign-in actions', () => {
  for (const action of closed) {
    gate(action, profile('active'));
    assert.throws(() => gate(action, undefined), { status: 403, message: 'Finish creating your account.' });
    assert.throws(() => gate(action, profile('pending')), {
      status: 403,
      message: 'Your account is waiting for approval.',
    });
    assert.throws(() => gate(action, profile('disabled')), {
      status: 403,
      message: 'This account has been turned off.',
    });
  }
});

test('gate always allows the sign-in actions', () => {
  for (const action of open)
    for (const who of [undefined, profile('pending'), profile('disabled'), profile('active')]) gate(action, who);
});

test('gate refuses a state it does not know', () => {
  assert.throws(() => gate('plan', profile('odd' as State)), { status: 403 });
});

test('clientKey reads the first address of the configured header only', (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  const headers = new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' });
  process.env = { ...original, KN_CLIENT_IP_HEADER: 'x-forwarded-for' };
  assert.equal(clientKey(headers), '203.0.113.9');
  assert.equal(clientKey(new Headers()), undefined);
  assert.equal(clientKey(new Headers({ 'x-forwarded-for': ' , 10.0.0.1' })), undefined);
  process.env.KN_CLIENT_IP_HEADER = '';
  assert.equal(clientKey(headers), undefined);
});
