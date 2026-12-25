import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { addDays, dayIST, type RequestInfo } from '../lib/core.ts';
import { checkedLocalProvider, cloudProvider } from '../lib/provider.ts';

const create = { op: 'create' as const, title: 'Service test' };
const offer = { date: addDays(dayIST(), 1), time: '12:00', minutes: 60, fee: 0, note: '' };

test('local acceptance validates permissions and rechecks the version after the calendar call', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'kalnahi-'));
  const old = process.cwd();
  process.chdir(folder);
  t.after(() => {
    process.chdir(old);
    rmSync(folder, { recursive: true, force: true });
  });
  const result = await checkedLocalProvider(create);
  if (!('ownerKey' in result)) throw Error('Missing keys');
  const id = result.info.id;
  const post = { op: 'offer' as const, id, key: result.providerKey, offer };
  await checkedLocalProvider({ ...post, version: 1 });
  const accept = { op: 'accept' as const, id, key: result.ownerKey, version: 2 };
  const check = t.mock.fn(async () => {});
  await assert.rejects(checkedLocalProvider({ ...accept, key: result.providerKey }, check), /unavailable/);
  assert.equal(check.mock.callCount(), 0);
  await assert.rejects(
    checkedLocalProvider(accept, async (slot) => {
      assert.deepEqual(slot, offer);
      await checkedLocalProvider({ ...post, version: 2, offer: { ...offer, time: '14:00' } });
    }),
    /changed/,
  );
  const final = await checkedLocalProvider({ ...accept, version: 3 }, check);
  assert.equal(final.info.offer?.time, '14:00');
  assert.equal(final.info.phase, 'confirmed');
});

test('cloud links are scoped, owner actions need both credentials, and only one writer wins', async (t) => {
  const user = randomUUID();
  const originalEnv = process.env;
  t.after(() => {
    process.env = originalEnv;
  });
  process.env = {
    ...originalEnv,
    SUPABASE_URL: 'https://test.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_placeholder',
  };
  let row: { id: string; user_id: string; info: RequestInfo } | undefined;
  t.mock.method(globalThis, 'fetch', async (url: URL, opts: RequestInit) => {
    assert.equal(url.href.split('?')[0], 'https://test.invalid/rest/v1/kn_requests');
    assert.equal(new Headers(opts.headers).get('apikey'), 'sb_secret_placeholder');
    if (opts.method === 'POST') {
      row = JSON.parse(String(opts.body));
      return Response.json([{ id: row!.id }]);
    }
    const filters = url.searchParams;
    if (!row || filters.get('id') !== 'eq.' + row.id) return Response.json([]);
    if (opts.method === 'GET') return Response.json([row]);
    assert.equal(opts.method, 'PATCH');
    assert.equal(filters.get('user_id'), 'eq.' + row.user_id);
    assert.match(filters.get('expires_ms')!, /^gt\.\d+$/);
    if (filters.get('version') !== 'eq.' + row.info.version) return Response.json([]);
    row.info = JSON.parse(String(opts.body)).info;
    return Response.json([{ id: row.id }]);
  });
  await assert.rejects(cloudProvider(create), /Sign in/);
  const created = await cloudProvider(create, user);
  if (!('ownerKey' in created)) throw Error('Missing keys');
  const {
    info: { id },
    providerKey,
    ownerKey,
  } = created;
  assert.ok(!JSON.stringify(row).includes(providerKey) && !JSON.stringify(row).includes(ownerKey));
  const read = { op: 'read' as const, id, key: ownerKey };
  await assert.rejects(cloudProvider(read), /invalid/);
  await assert.rejects(cloudProvider(read, randomUUID()), /invalid/);
  await assert.rejects(cloudProvider({ ...read, key: randomUUID() }, user), /invalid/);
  const post = { op: 'offer' as const, id, key: providerKey, offer, version: 1 };
  assert.deepEqual(Object.keys(await cloudProvider(post)), ['info']);
  const accept = { op: 'accept' as const, id, key: ownerKey, version: 2 };
  await assert.rejects(
    cloudProvider(accept, user, async () => {
      throw Error('Calendar busy');
    }),
    /busy/,
  );
  assert.equal(row!.info.phase, 'offered');
  await assert.rejects(
    cloudProvider(accept, user, async () => {
      await cloudProvider({ ...post, version: 2, offer: { ...offer, fee: 350 } });
    }),
    /changed/,
  );
  await assert.rejects(cloudProvider({ ...accept, version: 3 }, user), /₹0/);
  await cloudProvider({ ...post, version: 3 });
  const booked = await cloudProvider({ ...accept, version: 4 }, user);
  assert.equal(booked.info.phase, 'confirmed');
  row!.info.expires = Date.now() - 1;
  await assert.rejects(cloudProvider({ ...read, key: providerKey }), /expired/);
  assert.equal((await cloudProvider(read, user)).info.reference, booked.info.reference);
});
