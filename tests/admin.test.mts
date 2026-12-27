import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as operations from '../lib/admin.ts';
import { metered, spentToday } from '../lib/meter.ts';
import { ZodError } from 'zod';

const now = Date.parse('2026-12-27T06:00:00Z'); // 11:30 AM in India
const ids = ['a', 'b', 'c', 'd', 'e'].map((c) => c.repeat(8) + '-0000-4000-8000-000000000000');
const [owner, priya, aman, rahul, gone] = ids;
const admin = (body: unknown, caller = owner) => operations.admin(body, caller);
type Row = Record<string, unknown>;
const person = (user_id: string, name: string, state: string, last_seen: string | null): Row => ({
  user_id,
  email: name.toLowerCase() + '@example.org',
  name,
  phone: '',
  state,
  daily_limit_paise: 2500,
  created_at: '2026-12-01T00:00:00+00:00',
  last_seen,
  app_version: null,
});
const used = (user_id: string, at: string, op: string, cost_paise: number, ok = true, status: number | null = null) => ({
  user_id,
  at,
  op,
  ok,
  status,
  units: 7,
  cost_paise,
});

// Answers like the two tables: filters, order, paging and only the columns asked for.
function cloud(t: TestContext, usage: ReturnType<typeof used>[] = []) {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = {
    ...original,
    SUPABASE_URL: 'https://db.example.org',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only',
    KN_ADMIN_EMAILS: 'Owner@Example.org',
  };
  t.mock.method(Date, 'now', () => now);
  const db = {
    profiles: [
      person(rahul, 'Rahul', 'disabled', null),
      person(owner, 'Owner', 'active', '2026-12-27T05:54:59+00:00'),
      person(aman, 'Aman', 'pending', null),
      person(priya, 'Priya', 'active', '2026-12-27T05:55:00+00:00'),
    ],
    usage: usage.map((row, i) => ({ id: i + 1, ...row })) as Row[],
    failWrites: false,
    patches: [] as { user: string; body: Row }[],
    reads: 0,
  };
  t.mock.method(globalThis, 'fetch', async (address: string, init: RequestInit) => {
    const url = new URL(address);
    assert.equal(url.host, 'db.example.org');
    const q = url.searchParams;
    const profiles = url.pathname.endsWith('/kn_profiles');
    let rows = profiles ? db.profiles : db.usage;
    const user = q.get('user_id')?.replace('eq.', '');
    if (user) rows = rows.filter((r) => r.user_id === user);
    if (init.method === 'PATCH') {
      db.patches.push({ user: user!, body: JSON.parse(String(init.body)) });
      return Response.json(rows);
    }
    if (init.method === 'POST') return Response.json([], { status: db.failWrites ? 500 : 200 });
    db.reads++;
    if (q.has('ok')) rows = rows.filter((r) => 'eq.' + r.ok === q.get('ok'));
    const from = q.get('at')?.replace('gte.', '');
    if (from) rows = rows.filter((r) => Date.parse(String(r.at)) >= Date.parse(from));
    if (q.get('order')?.startsWith('at.desc'))
      rows = rows.toSorted((a, b) => Date.parse(String(b.at)) - Date.parse(String(a.at)));
    const offset = Number(q.get('offset') || 0);
    rows = rows.slice(offset, offset + Math.min(1000, Number(q.get('limit') || 1000)));
    const columns = q.get('select')!;
    if (columns !== '*')
      rows = rows.map((r) => Object.fromEntries(columns.split(',').map((c) => [c, r[c]])));
    return Response.json(rows);
  });
  return db;
}
const refused = (message: string, status = 400) => ({ message, status });

type Users = {
  users: { user_id: string; name: string; admin: boolean; online: boolean; callsToday: number; paiseToday: number }[];
  pending: number;
  active: number;
  paiseToday: number;
};
type Usage = {
  days: { day: string; paise: number; calls: number; byOp: Record<string, { calls: number; paise: number }> }[];
};

test('users: totals for today in India, pending first, then most recently seen', async (t) => {
  cloud(t, [
    used(priya, '2026-12-26T18:29:59+00:00', 'plan', 900), // yesterday in India
    used(priya, '2026-12-26T18:30:00+00:00', 'plan', 10),
    used(priya, '2026-12-27T01:00:00+00:00', 'speak', 200),
    used(priya, '2026-12-27T02:00:00+00:00', 'talk', 5, false, 500),
    used(owner, '2026-12-27T03:00:00+00:00', 'plan', 4),
  ]);
  const r = (await admin({ op: 'users' })) as Users;
  assert.deepEqual(r.users.map((u) => u.name), ['Aman', 'Priya', 'Owner', 'Rahul']);
  assert.deepEqual([r.pending, r.active, r.paiseToday], [1, 2, 219]);
  const [, p, o, x] = r.users;
  assert.deepEqual([p.callsToday, p.paiseToday, p.online, p.admin], [2, 215, true, false]);
  assert.deepEqual([o.callsToday, o.paiseToday, o.online, o.admin], [1, 4, false, true]);
  assert.deepEqual([x.callsToday, x.paiseToday, x.online], [0, 0, false]);
  assert.equal(p.paiseToday, await spentToday(priya));
});

test('users: more than one page of rows is counted in full', async (t) => {
  cloud(t, Array.from({ length: 1001 }, () => used(priya, '2026-12-27T01:00:00+00:00', 'plan', 1)));
  const r = (await admin({ op: 'users' })) as Users;
  assert.equal(r.paiseToday, 1001);
});

test('usage: groups by day in India, newest first, and separates failed calls from their cost', async (t) => {
  cloud(t, [
    used(priya, '2026-11-27T18:00:00+00:00', 'plan', 50), // 31st day back
    used(priya, '2026-11-27T19:00:00+00:00', 'plan', 1),
    used(priya, '2026-12-26T18:00:00+00:00', 'plan', 2),
    used(priya, '2026-12-26T19:00:00Z', 'plan', 3),
    used(owner, '2026-12-27T01:00:00+00:00', 'talk', 40, false, 500),
    used(owner, '2026-12-27T01:00:00+00:00', 'talk', 30),
  ]);
  assert.deepEqual(await admin({ op: 'usage' }), {
    days: [
      { day: '2026-12-27', paise: 73, calls: 2, byOp: { plan: { calls: 1, paise: 3 }, talk: { calls: 1, paise: 70 } } },
      { day: '2026-12-26', paise: 2, calls: 1, byOp: { plan: { calls: 1, paise: 2 } } },
      { day: '2026-11-28', paise: 1, calls: 1, byOp: { plan: { calls: 1, paise: 1 } } },
    ],
  });
  const one = (await admin({ op: 'usage', user: owner })) as Usage;
  assert.deepEqual(one.days.map((d) => [d.day, d.paise, d.calls]), [['2026-12-27', 70, 1]]);
});

test('spend that could not be written is shown as the limit counts it', async (t) => {
  const db = cloud(t);
  db.failWrites = true;
  t.mock.method(console, 'error', () => {});
  await metered(rahul, 'document', async () => {
    const { report } = await import('../lib/tally.ts');
    report({ path: 'doc-ai/v1/job/extract' });
  }, 3);
  assert.equal(await spentToday(rahul), 300);
  const r = (await admin({ op: 'users' })) as Users;
  assert.equal(r.users.find((u) => u.user_id === rahul)!.paiseToday, 300);
  assert.equal(r.paiseToday, 300);
  for (const user of [undefined, rahul]) {
    const { days } = (await admin({ op: 'usage', user })) as Usage;
    assert.deepEqual(days, [{ day: '2026-12-27', paise: 300, calls: 0, byOp: {} }]);
  }
  assert.deepEqual(await admin({ op: 'usage', user: priya }), { days: [] });
});

test('errors: only failed rows, newest first, at most 100, with only the four fields', async (t) => {
  cloud(t, [
    used(priya, '2026-12-25T01:00:00+00:00', 'talk', 5, false, 500),
    used(priya, '2026-12-26T01:00:00+00:00', 'plan', 5),
    used(owner, '2026-12-26T02:00:00+00:00', 'speak', 0, false),
  ]);
  assert.deepEqual(await admin({ op: 'errors' }), {
    errors: [
      { at: '2026-12-26T02:00:00+00:00', email: 'owner@example.org', op: 'speak', status: null },
      { at: '2026-12-25T01:00:00+00:00', email: 'priya@example.org', op: 'talk', status: 500 },
    ],
  });
  cloud(t, Array.from({ length: 120 }, () => used(priya, '2026-12-25T01:00:00+00:00', 'talk', 5, false, 500)));
  assert.equal(((await admin({ op: 'errors' })) as { errors: unknown[] }).errors.length, 100);
});

test('approve, enable and disable change only the state of the named account', async (t) => {
  const db = cloud(t);
  await admin({ op: 'approve', user: aman });
  await admin({ op: 'enable', user: rahul });
  await admin({ op: 'disable', user: priya });
  assert.deepEqual(db.patches, [
    { user: aman, body: { state: 'active' } },
    { user: rahul, body: { state: 'active' } },
    { user: priya, body: { state: 'disabled' } },
  ]);
});

test('an owner account cannot be turned off', async (t) => {
  const db = cloud(t);
  await assert.rejects(admin({ op: 'disable', user: owner }), refused('An owner account cannot be turned off.'));
  assert.deepEqual(db.patches, []);
});

test('owners cannot turn off their own account whatever email is stored for it', async (t) => {
  const db = cloud(t);
  for (const user of [priya, priya.toUpperCase()])
    await assert.rejects(
      admin({ op: 'disable', user }, priya),
      refused('An owner account cannot be turned off.'),
    );
  assert.equal(db.patches.length, 0);
});

test('changing an account that is gone says so', async (t) => {
  cloud(t);
  for (const op of ['approve', 'disable', 'enable'])
    await assert.rejects(
      admin({ op, user: gone }),
      refused('That account no longer exists. Refresh the list.', 404),
    );
});

test('limit accepts whole paise from 0 to 100000 only', async (t) => {
  const db = cloud(t);
  for (const paise of [-1, 100001, 12.5, '5', null, undefined])
    await assert.rejects(
      admin({ op: 'limit', user: priya, paise }),
      refused('Enter a limit between ₹0 and ₹1,000.'),
    );
  assert.equal(db.patches.length, 0);
  await admin({ op: 'limit', user: priya, paise: 0 });
  await admin({ op: 'limit', user: priya, paise: 100000 });
  assert.deepEqual(db.patches.map((p) => p.body), [{ daily_limit_paise: 0 }, { daily_limit_paise: 100000 }]);
});

test('an id that is not a UUID or an unknown operation never reaches the database', async (t) => {
  const db = cloud(t);
  const bad = 'x&select=*';
  for (const body of [
    { op: 'usage', user: bad },
    { op: 'approve', user: bad },
    { op: 'enable', user: bad },
    { op: 'disable', user: bad },
    { op: 'limit', user: bad, paise: 1 },
    { op: 'approve' },
    { op: 'delete', user: priya },
    {},
    null,
  ])
    await assert.rejects(admin(body), ZodError);
  assert.deepEqual([db.reads, db.patches.length], [0, 0]);
});
