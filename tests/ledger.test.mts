import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { empty } from '../lib/core.ts';
import { approvedWrite, sentReceipt } from '../lib/ledger.ts';
import { DisplayError } from '../lib/sarvam.ts';
import { workspace, snapshot } from '../lib/cloud.ts';

const email = { ...empty('email'), recipient: 'test@example.com', title: 'Test', details: 'A test.' };
test('durable action receipts, changed recipients, rejected and ambiguous attempts', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kn-action-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  let calls = 0;
  const send = async () => ({ id: String(++calls) });
  const id = randomUUID();
  const write = (action = email) => approvedWrite(undefined, 'demo', id, action, send, root);
  assert.deepEqual(await write(), { receipt: '1' });
  assert.deepEqual(await write(), { receipt: '1' });
  assert.equal(await sentReceipt(undefined, id, root), '1');
  await assert.rejects(sentReceipt(undefined, randomUUID(), root), /No sent email/);
  await assert.rejects(sentReceipt(undefined, '../x', root));
  await assert.rejects(write({ ...email, recipient: 'different@example.com' }), /changed/);
  const next = randomUUID();
  const retry = (cb: () => Promise<{ id: string }>) =>
    approvedWrite(undefined, 'demo', next, email, cb, root);
  await assert.rejects(
    retry(async () => {
      throw new DisplayError('Busy', 409);
    }),
    /Busy/,
  );
  await assert.rejects(
    retry(async () => {
      throw Error('timeout');
    }),
    /unverified/,
  );
  await assert.rejects(retry(send), /Already attempted/);
  assert.equal(calls, 1);
});
test('cloud saves are owner-scoped and reject stale versions', async (t) => {
  const original = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = 'https://example.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  t.after(() => {
    for (const [key, value] of Object.entries({
      SUPABASE_URL: original.url,
      SUPABASE_SERVICE_ROLE_KEY: original.key,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const id = randomUUID();
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.searchParams.get('user_id'), 'eq.' + id);
    assert.equal(url.searchParams.get('version'), 'eq.2');
    assert.equal(init.method, 'PATCH');
    return Response.json([]);
  });
  const payload = { items: [], chat: [], cfg: { name: 'Test', language: 'Hinglish', dark: false } };
  assert.equal(snapshot.safeParse({ ...payload, items: [{ id: 'bad' }] }).success, false);
  await assert.rejects(workspace(id, { op: 'save', version: 2, payload }), /another device/);
});
