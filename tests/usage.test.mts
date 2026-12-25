import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpend, recordUsage, readUsage, saveSpend } from '../lib/usage.ts';
import { pollExtract } from '../lib/sarvam.ts';

test('recorded costs are in paise and can exceed the budget', () => {
  assert.equal(parseSpend('0.07'), 7);
  assert.equal(parseSpend('503.4'), 50340);
  for (const amount of ['-1', '', '1e2', '12.345', 'NaN']) assert.equal(parseSpend(amount), undefined);
});

test('usage skips local and status requests and keeps separate browser totals', (t) => {
  const store = new Map<string, string>();
  for (const [key, value] of Object.entries({
    window: new EventTarget(),
    localStorage: { getItem: store.get.bind(store), setItem: store.set.bind(store) },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  recordUsage('one', 'plan', { engine: 'local' });
  recordUsage('one', 'result', { processing: true });
  assert.equal(store.size, 0);
  recordUsage('one', 'plan', { engine: 'sarvam', reply: 'private' });
  recordUsage('two', 'document', { job: 'private' });
  assert.equal(saveSpend('one', '17.45'), true);
  assert.equal(readUsage('one').spentPaise, 1745);
  assert.equal(readUsage('one').plan, 1);
  assert.equal(readUsage('two').plan, 0);
  assert.equal(readUsage('two').document, 1);
  assert.equal(readUsage('two').spentPaise, undefined);
  assert.doesNotMatch([...store.values()].join(''), /private/);
});

test('Document AI page_num survives extraction while unknown terms stay absent', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(
      url.endsWith('/status')
        ? { status: 'completed' }
        : {
            result: { coverage: 'Covered', exclusions: null },
            annotations: { coverage: { confidence: 0.95, sources: [{ page_num: 3 }] } },
          },
    ),
  );
  const result = await pollExtract('stub', 'demo');
  assert.equal(result.fields?.length, 1);
  assert.equal(result.fields?.[0].page, 3);
});
