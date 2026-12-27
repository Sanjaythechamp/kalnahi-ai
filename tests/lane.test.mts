import test from 'node:test';
import assert from 'node:assert/strict';
import { lane } from '../lib/lane.ts';

function gate() {
  let open!: () => void, shut!: (e: Error) => void;
  const wait = new Promise<void>((resolve, reject) => ((open = resolve), (shut = reject)));
  return { wait, open, shut };
}
const settle = () => new Promise((r) => setTimeout(r));

test('a task waits for the one before it', async () => {
  const run = lane();
  const save = gate();
  const log: string[] = [];
  const first = run('limit', async () => {
    log.push('save');
    await save.wait;
    log.push('saved');
  });
  const second = run('approve', async () => {
    log.push('approve');
    return 7;
  });
  await settle();
  assert.deepEqual(log, ['save']);
  save.open();
  await first;
  assert.equal(await second, 7);
  assert.deepEqual(log, ['save', 'saved', 'approve']);
});

test('a failed task does not stop the next one', async () => {
  const run = lane();
  const first = run('limit', async () => {
    throw new Error('refused');
  });
  const second = run('approve', async () => 'done');
  await assert.rejects(first!, /refused/);
  assert.equal(await second, 'done');
});

test('the same task is dropped while it is running or queued, and accepted afterwards', async () => {
  const run = lane();
  const save = gate();
  let approvals = 0;
  const approve = async () => ++approvals;
  const first = run('limit', () => save.wait);
  assert.equal(run('limit', () => save.wait), undefined);
  const second = run('approve', approve);
  assert.equal(run('approve', approve), undefined);
  save.open();
  await first;
  assert.equal(await second, 1);
  assert.equal(await run('approve', approve), 2);
  const failing = run('limit', () => Promise.reject(new Error('refused')));
  await assert.rejects(failing!);
  assert.equal(await run('limit', async () => 'again'), 'again');
});
