import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, start, type Item } from '../lib/core.ts';
import { canRing, ringPhase, nextRing, snoozed, acknowledged, rang, retimed, RETRY_MS, SNOOZE_MS } from '../lib/ring.ts';

const task = (patch: Partial<Item> = {}): Item => ({
  ...empty('task'), id: 'a', title: 'Call the plumber', date: '2027-01-04', time: '08:00',
  status: 'open', ring: true, ...patch,
});
const T = start(task());
const min = 60000;

test('only open timed tasks with the switch on can ring', () => {
  assert.equal(canRing(task()), true);
  for (const patch of [{ ring: false }, { time: '' }, { date: '' }, { status: 'done' as const }, { kind: 'event' as const }])
    assert.equal(canRing(task(patch)), false, JSON.stringify(patch));
});

test('reminder first, ring after the wait, one retry, then no answer', () => {
  assert.equal(ringPhase(task(), T - 1), 'none');
  assert.equal(ringPhase(task(), T), 'remind');
  assert.equal(ringPhase(task(), T + 5 * min - 1), 'remind');
  assert.equal(ringPhase(task(), T + 5 * min), 'ring');
  assert.equal(ringPhase(task(), T + 1 * min, 1), 'ring');
  const once = task(rang(task(), 'missed', T + 5 * min));
  assert.equal(ringPhase(once, T + 5 * min + RETRY_MS - 1), 'wait');
  assert.equal(ringPhase(once, T + 5 * min + RETRY_MS), 'ring');
  const twice = { ...once, ...rang(once, 'declined', T + 15 * min) };
  assert.equal(ringPhase(twice, T + 16 * min), 'missed');
});

test('acting on the reminder, answering or snoozing stops or moves the ring', () => {
  assert.equal(ringPhase(task(acknowledged(task())), T + 6 * min), 'none');
  assert.equal(ringPhase(task(rang(task(), 'answered', T + 5 * min)), T + 20 * min), 'none');
  const later = task(snoozed(task(), T + 2 * min));
  assert.equal(later.ringFrom, T + 2 * min + SNOOZE_MS);
  assert.equal(ringPhase(later, T + 6 * min), 'none');
  assert.equal(ringPhase(later, T + 12 * min), 'remind');
  assert.equal(ringPhase(later, T + 17 * min), 'ring');
  assert.deepEqual(retimed({ time: '09:00' }), { time: '09:00', ringFrom: undefined, ringAck: undefined });
  assert.deepEqual(retimed({ title: 'x' }), { title: 'x' });
});

test('a tab opened long after the task time does not ring', () => {
  assert.equal(ringPhase(task(), T + 60 * min), 'ring');
  assert.equal(ringPhase(task(), T + 60 * min + 1), 'missed');
  assert.equal(ringPhase(task(), T + 7 * 60 * min), 'missed');
});

test('one call at a time: the earliest due task rings, the other waits its turn', () => {
  const a = task(), b = task({ id: 'b', title: 'Gym' }), c = task({ id: 'c', time: '07:58' });
  assert.equal(nextRing([b, a], T + 5 * min)?.id, 'a');
  assert.equal(nextRing([b, a, c], T + 5 * min)?.id, 'c');
  assert.equal(nextRing([a, b], T + 1 * min), undefined);
  assert.equal(nextRing([{ ...a, ...rang(a, 'answered', T + 5 * min) }, b], T + 6 * min)?.id, 'b');
});

test('ring history keeps the newest ten', () => {
  let i = task();
  for (let n = 0; n < 12; n++) i = { ...i, ...rang(i, 'missed', T + n) };
  assert.equal(i.rings!.length, 10);
  assert.equal(i.rings!.at(-1)!.at, T + 11);
});
