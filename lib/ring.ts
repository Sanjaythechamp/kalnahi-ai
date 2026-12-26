import { start, type Item } from './core.ts';

// kalNahi calls. A timed task with the switch on gets a reminder at its time. If the owner
// does not act on it, kalNahi rings, retries once, and then gives up.
export type Ring = NonNullable<Item['rings']>[number];
export type RingPhase = 'none' | 'remind' | 'ring' | 'wait' | 'missed';
export const RING_SECONDS = 30,
  RETRY_MS = 600000,
  SNOOZE_MS = 600000,
  // A reminder older than this no longer rings: nobody wants a morning call in the afternoon.
  STALE_MS = 3600000;

export function canRing(i: Item) {
  return i.kind === 'task' && i.status === 'open' && !!i.ring && Number.isFinite(start(i));
}
export const ringTime = (i: Item) => i.ringFrom ?? start(i);

export function ringPhase(i: Item, now: number, ringAfter = 5): RingPhase {
  if (!canRing(i)) return 'none';
  const from = ringTime(i);
  if (now < from || i.ringAck === from) return 'none';
  const since = (i.rings || []).filter((r) => r.at >= from);
  if (since.some((r) => r.result === 'answered')) return 'none';
  if (since.length >= 2) return 'missed';
  if (since.length) {
    if (now < since[0].at + RETRY_MS) return 'wait';
    return now - from > STALE_MS + RETRY_MS ? 'missed' : 'ring';
  }
  if (now < from + ringAfter * 60000) return 'remind';
  return now - from > STALE_MS ? 'missed' : 'ring';
}
// One call at a time: the earliest due task rings first.
export function nextRing(items: Item[], now: number, ringAfter?: number) {
  return items
    .filter((i) => ringPhase(i, now, ringAfter) === 'ring')
    .sort((a, b) => ringTime(a) - ringTime(b) || (a.id < b.id ? -1 : 1))[0];
}
export const snoozed = (_i: Item, now: number): Partial<Item> => ({ ringFrom: now + SNOOZE_MS, ringAck: undefined });
export const acknowledged = (i: Item): Partial<Item> => ({ ringAck: ringTime(i) });
export const rang = (i: Item, result: Ring['result'], now: number): Partial<Item> => ({
  rings: [...(i.rings || []), { at: now, result }].slice(-10),
});
// A new date or time starts the reminder over.
export const retimed = (patch: Partial<Item>): Partial<Item> =>
  'date' in patch || 'time' in patch ? { ...patch, ringFrom: undefined, ringAck: undefined } : patch;
