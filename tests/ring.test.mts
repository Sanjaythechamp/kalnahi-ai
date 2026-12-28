import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, start, type Item } from '../lib/core.ts';
import { canRing, ringPhase, nextRing, snoozed, acknowledged, rang, retimed, restAfter, ringSeconds, waitingCalls, RETRY_MS, SNOOZE_MS, REST_MS } from '../lib/ring.ts';

const task = (patch: Partial<Item> = {}): Item => ({
  ...empty('task'), id: 'a', title: 'Call the plumber', date: '2027-01-04', time: '08:00',
  status: 'open', ring: true, ...patch,
});
const T = start(task());
const min = 60000;

test('anything timed that still needs its owner can ring when the switch is on', () => {
  assert.equal(canRing(task()), true);
  for (const patch of [{ ring: false }, { time: '' }, { date: '' }, { status: 'done' as const }, { kind: 'event' as const }])
    assert.equal(canRing(task(patch)), false, JSON.stringify(patch));
  assert.equal(canRing(task({ kind: 'event', status: 'booked' })), true);
  for (const kind of ['email', 'whatsapp', 'instagram'] as const) {
    assert.equal(canRing(task({ kind, status: 'draft' })), true, kind);
    assert.equal(canRing(task({ kind, status: 'sent' })), false, kind);
  }
  assert.equal(canRing(task({ kind: 'service', status: 'booked' })), false);
});

test('reminder first, ring after the wait, two more calls, then no answer', () => {
  assert.equal(ringPhase(task(), T - 1), 'none');
  assert.equal(ringPhase(task(), T), 'remind');
  assert.equal(ringPhase(task(), T + 1 * min - 1), 'remind');
  assert.equal(ringPhase(task(), T + 1 * min), 'ring');
  assert.equal(ringPhase(task(), T + 5 * min - 1, { ringAfter: 5 }), 'remind');
  assert.equal(ringPhase(task(), T + 5 * min, { ringAfter: 5 }), 'ring');
  const once = task(rang(task(), 'missed', T + 5 * min));
  assert.equal(ringPhase(once, T + 5 * min + RETRY_MS - 1), 'wait');
  assert.equal(ringPhase(once, T + 5 * min + RETRY_MS), 'ring');
  const twice = { ...once, ...rang(once, 'declined', T + 15 * min) };
  assert.equal(ringPhase(twice, T + 16 * min), 'wait');
  assert.equal(ringPhase(twice, T + 25 * min), 'ring');
  assert.equal(ringPhase({ ...twice, ...rang(twice, 'missed', T + 25 * min) }, T + 40 * min), 'missed');
});

test('the wait before calling again and the number of calls come from Settings', () => {
  const once = task(rang(task(), 'missed', T + 5 * min));
  assert.equal(ringPhase(once, T + 7 * min - 1, { ringAgain: 2 }), 'wait');
  assert.equal(ringPhase(once, T + 7 * min, { ringAgain: 2 }), 'ring');
  assert.equal(ringPhase(once, T + 30 * min, { ringTries: 1 }), 'missed');
  let i = once;
  for (let n = 2; n <= 5; n++) {
    assert.equal(ringPhase(i, i.rings!.at(-1)!.at + 2 * min, { ringAgain: 2, ringTries: 5 }), 'ring', 'call ' + n);
    i = { ...i, ...rang(i, 'missed', i.rings!.at(-1)!.at + 2 * min) };
  }
  assert.equal(ringPhase(i, T + 60 * min, { ringAgain: 2, ringTries: 5 }), 'missed');
  // A completed task is never called again, whatever is left.
  assert.equal(ringPhase({ ...once, status: 'done' }, T + 20 * min), 'none');
  // A call-again that was due long before the tab came back does not ring.
  assert.equal(ringPhase(once, T + 15 * min + 60 * min + 1), 'missed');
  assert.equal(ringSeconds(), 30);
  assert.equal(ringSeconds({ ringSeconds: 45 }), 45);
});

test('a task that comes due during a call waits, and the line rests before it rings', () => {
  const a = task({ time: '12:19' }), b = task({ id: 'b', title: 'Gym', time: '12:25' });
  const at = (hm: string) => start(task({ time: hm }));
  // 12:26, on the call about a: b is past its time and shows as waiting; a itself does not.
  assert.deepEqual(waitingCalls([a, b], 'a', at('12:26')).map((i) => i.id), ['b']);
  assert.deepEqual(waitingCalls([a, b], 'a', at('12:24')), []);
  // 12:35, the call ends: a was answered, b is the next to ring.
  const done = { ...a, ...rang(a, 'answered', at('12:20')) };
  assert.equal(nextRing([done, b], at('12:35'))?.id, 'b');
  assert.equal(restAfter('answered'), REST_MS);
  assert.ok(restAfter('missed') < REST_MS && restAfter('declined') > 0 && restAfter('snoozed') > 0);
  // Handled in the call (moved or done), b does not ring afterwards.
  assert.equal(nextRing([done, { ...b, status: 'done' }], at('12:35')), undefined);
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
  assert.equal(nextRing([a, b], T + 1 * min - 1), undefined);
  assert.equal(nextRing([{ ...a, ...rang(a, 'answered', T + 5 * min) }, b], T + 6 * min)?.id, 'b');
});

test('ring history keeps the newest ten', () => {
  let i = task();
  for (let n = 0; n < 12; n++) i = { ...i, ...rang(i, 'missed', T + n) };
  assert.equal(i.rings!.length, 10);
  assert.equal(i.rings!.at(-1)!.at, T + 11);
});

test('the phone is told what is still to ring: the reminder, the call after it, and the calls left', async () => {
  const { alarms, outcomePatch } = await import('../lib/ring.ts');
  const a = task();
  assert.deepEqual(alarms([a], T - min), [
    { id: 'a', title: 'Call the plumber', notifyAt: T, ringAt: T + min, left: 3, tries: 3, afterMs: min, againMs: 10 * min, seconds: 30 },
  ]);
  // After one missed call the reminder is not shown again, and the next call comes after the wait.
  const once = task(rang(a, 'missed', T + min));
  assert.deepEqual(
    alarms([once], T + 2 * min).map((x) => [x.notifyAt, x.ringAt, x.left]),
    [[0, T + 11 * min, 2]],
  );
  // Nothing for a task with the switch off, one already answered, or one whose calls are used up.
  assert.deepEqual(alarms([task({ ring: false }), task(rang(a, 'answered', T + min))], T), []);
  assert.deepEqual(alarms([a], T, { ringTries: 0 }), []);
  // What the phone did is recorded the way the app itself would record it.
  assert.deepEqual(outcomePatch(a, { id: 'a', result: 'done', at: T + 5 }), { status: 'done', finished: T + 5, due: '' });
  assert.deepEqual(outcomePatch(a, { id: 'a', result: 'missed', at: T + 5 }), { rings: [{ at: T + 5, result: 'missed' }] });
  assert.equal(outcomePatch(a, { id: 'a', result: 'seen', at: T + 5 }).ringAck, T);
  assert.equal(outcomePatch(a, { id: 'a', result: 'snoozed', at: T }).ringFrom, T + 600000);
});

test('moving a task is remembered: the day and time before and after, each time', async () => {
  const { shifted } = await import('../lib/core.ts');
  const a = task();
  const once = shifted(a, { date: '2026-08-01', time: '09:00' }, 5);
  assert.deepEqual(once.shifts, [{ at: 5, from: { date: a.date, time: a.time }, to: { date: '2026-08-01', time: '09:00' } }]);
  const twice = shifted({ ...a, ...once, date: '2026-08-01', time: '09:00' }, { time: '18:00' }, 9);
  assert.equal(twice.shifts!.length, 2);
  assert.deepEqual(twice.shifts![1].to, { date: '2026-08-01', time: '18:00' });
  // Giving a task its first day, saving the same time again, or changing something else is not a move.
  assert.deepEqual(shifted({ ...a, date: '', time: '' }, { date: '2026-08-01' }, 5), {});
  assert.deepEqual(shifted(a, { date: a.date, time: a.time }, 5), {});
  assert.deepEqual(shifted(a, { title: 'x' }, 5), {});
});
