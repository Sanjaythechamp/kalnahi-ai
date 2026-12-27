import test from 'node:test';
import assert from 'node:assert/strict';
import { improveInput, improveMail } from '../lib/improve.ts';

const chat = (content: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { total_tokens: 50 } }));
const mail = { title: 'invoice', details: 'hi rahul invoice 4521 for 12000 rupees is attached pay by 5 jan' };

test('improving an email returns the rewritten subject and text and sends only that email', async (t) => {
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    bodies.push(String(options.body));
    return chat({ title: 'Invoice 4521', details: 'Dear Rahul,\n\nInvoice 4521 for 12000 rupees is attached. Please pay by 5 Jan.\n\nThank you.' });
  });
  const out = await improveMail('k', mail);
  assert.deepEqual(out, { title: 'Invoice 4521', details: 'Dear Rahul,\n\nInvoice 4521 for 12000 rupees is attached. Please pay by 5 Jan.\n\nThank you.' });
  assert.equal(bodies.length, 1);
  assert.match(bodies[0], /hi rahul invoice 4521/);
});

test('a rewrite that brings in a number or an address the writer did not give is asked for again, then refused', async (t) => {
  let calls = 0;
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    chat({ title: 'Invoice', details: ++calls === 1 ? 'Dear Rahul, please pay 15000 rupees by 5 Jan for invoice 4521.' : 'Dear Rahul, invoice 4521 for 12000 rupees is attached. Please pay by 5 Jan.' }),
  );
  assert.match((await improveMail('k', mail)).details, /12000 rupees/);
  assert.equal(calls, 2);
  mock.mock.restore();
  t.mock.method(globalThis, 'fetch', async () => chat({ title: 'Invoice', details: 'Dear Rahul, write to accounts@example.org about invoice 4521.' }));
  await assert.rejects(improveMail('k', mail), /could not improve/i);
});

test('an empty or unreadable rewrite is asked for again, then reported, and a blank subject keeps the old one', async (t) => {
  let calls = 0;
  const mock = t.mock.method(globalThis, 'fetch', async () => (++calls, chat({ title: '', details: '  ' })));
  await assert.rejects(improveMail('k', mail), /could not improve/i);
  assert.equal(calls, 2);
  mock.mock.restore();
  t.mock.method(globalThis, 'fetch', async () => chat({ title: ' ', details: 'Dear Rahul, invoice 4521 is attached.' }));
  assert.equal((await improveMail('k', mail)).title, 'invoice');
});

test('there must be some text to improve', () => {
  assert.equal(improveInput.safeParse({ title: 'x', details: '   ' }).success, false);
  assert.equal(improveInput.safeParse({ title: '', details: 'hello' }).success, true);
  assert.equal(improveInput.safeParse({ title: '', details: 'x'.repeat(1601) }).success, false);
});
