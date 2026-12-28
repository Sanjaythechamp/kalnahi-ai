import { start, type Item, type Settings } from './core.ts';

// kalNahi calls. Anything with a time and the switch on gets a reminder at that time. If the owner
// does not act on it, kalNahi rings, calls again after a wait while it stays unanswered, and then gives up.
export type Ring = NonNullable<Item['rings']>[number];
export type RingPhase = 'none' | 'remind' | 'ring' | 'wait' | 'missed';
// Minutes between the reminder and the call, unless Settings says otherwise.
export const AFTER_MINUTES = 1;
export type RingCfg = Pick<Settings, 'ringAfter' | 'ringSeconds' | 'ringAgain' | 'ringTries'>;
// How long a phone rings before it gives up, the wait before calling again, and how many calls one reminder gets.
export const RING_SECONDS = 30,
  AGAIN_MINUTES = 10,
  TRIES = 3,
  RETRY_MS = AGAIN_MINUTES * 60000,
  SNOOZE_MS = 600000,
  // The pause after a conversation before the next call rings, and the shorter one after a call nobody took.
  REST_MS = 60000,
  SHORT_REST_MS = 15000,
  // A reminder older than this no longer rings: nobody wants a morning call in the afternoon.
  STALE_MS = 3600000;

// What each kind looks like while it still needs its owner. A service visit is agreed with the provider and has no call.
const pending: Partial<Record<Item['kind'], Item['status']>> = {
  task: 'open',
  event: 'booked',
  email: 'draft',
  whatsapp: 'draft',
  instagram: 'draft',
};
export const callable = (i: Pick<Item, 'kind' | 'status'>) => pending[i.kind] === i.status;
export function canRing(i: Item) {
  return callable(i) && !!i.ring && Number.isFinite(start(i));
}
export const ringSeconds = (cfg?: RingCfg) => cfg?.ringSeconds ?? RING_SECONDS;
// After a call the line rests, so a waiting call does not ring the instant the owner hangs up.
export const restAfter = (result: 'answered' | 'missed' | 'declined' | 'snoozed') =>
  result === 'answered' ? REST_MS : SHORT_REST_MS;
export const ringTime = (i: Item) => i.ringFrom ?? start(i);

export function ringPhase(i: Item, now: number, cfg?: RingCfg): RingPhase {
  const ringAfter = cfg?.ringAfter ?? AFTER_MINUTES;
  const again = (cfg?.ringAgain ?? AGAIN_MINUTES) * 60000;
  if (!canRing(i)) return 'none';
  const from = ringTime(i);
  if (now < from || i.ringAck === from) return 'none';
  const since = (i.rings || []).filter((r) => r.at >= from);
  if (since.some((r) => r.result === 'answered')) return 'none';
  if (since.length >= (cfg?.ringTries ?? TRIES)) return 'missed';
  if (since.length) {
    const due = since[since.length - 1].at + again;
    if (now < due) return 'wait';
    return now - due > STALE_MS ? 'missed' : 'ring';
  }
  if (now < from + ringAfter * 60000) return 'remind';
  return now - from > STALE_MS ? 'missed' : 'ring';
}
// What the Android app needs to remind and ring by itself while kalNahi is closed: for each item still owed a
// call, when to show the reminder (0 when it was already shown), when to ring, how many calls are left,
// and how many a snoozed reminder gets.
export type Alarm = { id: string; title: string; notifyAt: number; ringAt: number; left: number; tries: number; afterMs: number; againMs: number; seconds: number };
export function alarms(items: Item[], now: number, cfg?: RingCfg): Alarm[] {
  const afterMs = (cfg?.ringAfter ?? AFTER_MINUTES) * 60000;
  const againMs = (cfg?.ringAgain ?? AGAIN_MINUTES) * 60000;
  return items
    .flatMap((i) => {
      if (!canRing(i)) return [];
      const from = ringTime(i);
      if (i.ringAck === from) return [];
      const since = (i.rings || []).filter((r) => r.at >= from);
      const tries = cfg?.ringTries ?? TRIES;
      const left = tries - since.length;
      if (left <= 0 || since.some((r) => r.result === 'answered')) return [];
      const ringAt = since.length ? since[since.length - 1].at + againMs : from + afterMs;
      if (now - ringAt > STALE_MS) return [];
      return [{ id: i.id, title: i.title.slice(0, 120), notifyAt: since.length ? 0 : from, ringAt, left, tries, afterMs, againMs, seconds: ringSeconds(cfg) }];
    })
    .sort((a, b) => a.ringAt - b.ringAt)
    .slice(0, 50);
}
// One call at a time: the earliest due task rings first.
export function nextRing(items: Item[], now: number, cfg?: RingCfg) {
  return items
    .filter((i) => ringPhase(i, now, cfg) === 'ring')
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
// The other items whose time has come while a call is on: shown on the call screen and told to the AI.
export function waitingCalls(items: Item[], talkingId: string, now: number, cfg?: RingCfg) {
  return items
    .filter((i) => i.id !== talkingId && ['remind', 'ring'].includes(ringPhase(i, now, cfg)))
    .sort((a, b) => ringTime(a) - ringTime(b) || (a.id < b.id ? -1 : 1));
}
// What the phone did about a reminder or a call while the app was closed, and the change that records it.
export type Outcome = { id: string; result: 'done' | 'snoozed' | 'seen' | 'missed' | 'declined'; at: number };
export function outcomePatch(i: Item, o: Outcome): Partial<Item> {
  if (o.result === 'done') return i.kind === 'task' && i.status === 'open' ? { status: 'done', finished: o.at, due: '' } : acknowledged(i);
  if (o.result === 'snoozed') return snoozed(i, o.at);
  if (o.result === 'seen') return acknowledged(i);
  return rang(i, o.result, o.at);
}
