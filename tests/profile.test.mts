import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createProfile, getProfile, isAdmin, listProfiles, setLimit, setState, touch } from '../lib/profile.ts';

type Call = { url: URL; method: string; body: Record<string, unknown> | undefined };

function cloud(t: TestContext, rows: object[] = []) {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = {
    ...original,
    SUPABASE_URL: 'https://db.example.org',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only',
    KN_ADMIN_EMAILS: 'owner@example.org',
    KN_APPROVAL: 'on',
  };
  const calls: Call[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: new URL(url), method: init.method!, body });
    return Response.json(init.method === 'POST' ? [body] : rows);
  });
  return calls;
}

test('isAdmin ignores case and spaces and is false when unset', (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = { ...original, KN_ADMIN_EMAILS: ' Owner@Example.org , two@example.org' };
  assert.equal(isAdmin('owner@example.org'), true);
  assert.equal(isAdmin(' TWO@example.org '), true);
  assert.equal(isAdmin('x@example.org'), false);
  delete process.env.KN_ADMIN_EMAILS;
  assert.equal(isAdmin('owner@example.org'), false);
  assert.equal(isAdmin(''), false);
});

test('with approval off, which is the default, a new account is active at once', async (t) => {
  const calls = cloud(t);
  delete process.env.KN_APPROVAL;
  await createProfile({ id: randomUUID(), email: 'new@example.org' }, { name: 'New', phone: '' });
  assert.equal(calls.at(-1)!.body!.state, 'active');
});

test('createProfile makes an owner active and anyone else pending with a 2500 limit', async (t) => {
  const calls = cloud(t);
  const owner = randomUUID();
  const other = randomUUID();
  const made = await createProfile({ id: owner, email: ' Owner@Example.org ' }, { name: ' Asha ', phone: '' });
  await createProfile({ id: other, email: 'New@Example.org' }, { name: 'Ravi', phone: '+91 98765-43210' });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url.pathname, '/rest/v1/kn_profiles');
  assert.deepEqual(calls[0].body, {
    user_id: owner,
    email: 'owner@example.org',
    name: 'Asha',
    phone: '',
    state: 'active',
    daily_limit_paise: 2500,
  });
  assert.deepEqual(calls[1].body, {
    user_id: other,
    email: 'new@example.org',
    name: 'Ravi',
    phone: '+91 98765-43210',
    state: 'pending',
    daily_limit_paise: 2500,
  });
  assert.equal(made.user_id, owner);
});

test('createProfile rejects an empty name and a phone with letters', async (t) => {
  const calls = cloud(t);
  const user = { id: randomUUID(), email: 'new@example.org' };
  for (const input of [
    { name: '  ', phone: '' },
    { name: 'a'.repeat(61), phone: '' },
    { name: 'Ravi', phone: 'call me now' },
    { name: 'Ravi', phone: '123456' },
    { name: 'Ravi', phone: '1'.repeat(21) },
    { name: 'Ravi', phone: '', state: 'active' },
  ])
    await assert.rejects(createProfile(user, input));
  assert.equal(calls.length, 0);
});

test('getProfile and listProfiles read from kn_profiles', async (t) => {
  const row = { user_id: randomUUID(), state: 'active' };
  const calls = cloud(t, [row]);
  assert.deepEqual(await getProfile(row.user_id), row);
  assert.deepEqual(await listProfiles(), [row]);
  assert.equal(calls[0].url.searchParams.get('user_id'), 'eq.' + row.user_id);
  assert.equal(calls[1].url.searchParams.get('user_id'), null);
  assert.equal(calls[1].url.searchParams.get('order'), 'created_at.desc');
  for (const call of calls) {
    assert.equal(call.method, 'GET');
    assert.equal(call.url.pathname, '/rest/v1/kn_profiles');
  }
});

test('getProfile returns undefined when there is no profile', async (t) => {
  cloud(t);
  assert.equal(await getProfile(randomUUID()), undefined);
});

test('setState and setLimit change only the named user', async (t) => {
  const id = randomUUID();
  const calls = cloud(t, [{ user_id: id }]);
  await setState(id, 'disabled');
  await setLimit(id, 5000);
  assert.deepEqual(
    calls.map((c) => [c.method, c.url.pathname, c.url.searchParams.get('user_id'), c.body]),
    [
      ['PATCH', '/rest/v1/kn_profiles', 'eq.' + id, { state: 'disabled' }],
      ['PATCH', '/rest/v1/kn_profiles', 'eq.' + id, { daily_limit_paise: 5000 }],
    ],
  );
});

test('setState reports an account that no longer exists', async (t) => {
  cloud(t);
  await assert.rejects(setState(randomUUID(), 'active'), {
    message: 'That account no longer exists. Refresh the list.',
    status: 404,
  });
});

test('setLimit reports an account that no longer exists', async (t) => {
  cloud(t);
  await assert.rejects(setLimit(randomUUID(), 5000), {
    message: 'That account no longer exists. Refresh the list.',
    status: 404,
  });
});

test('touch writes last_seen at most once a minute per user', async (t) => {
  const calls = cloud(t);
  const id = randomUUID();
  await touch(id, '1.0.3', 0);
  await touch(id, '1.0.3', 30000);
  assert.equal(calls.length, 1);
  await touch(id, '1.0.4', 61000);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].method, 'PATCH');
  assert.equal(calls[1].url.searchParams.get('user_id'), 'eq.' + id);
  assert.deepEqual(calls[1].body, { last_seen: new Date(61000).toISOString(), app_version: '1.0.4' });
  await touch(randomUUID(), null, 61000);
  assert.equal(calls.length, 3);
});
