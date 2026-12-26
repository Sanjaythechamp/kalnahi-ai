import { clock, start, type Item, type Message, type RequestInfo } from '../lib/core.ts';

export type ActivityItem = Item & { googleUncertain?: boolean };
export type Chat = Message & { engine?: string };
type History = { items: ActivityItem[]; chat: Chat[] };

export function activity(chat: Chat[], text: string): Chat[] {
  return [...chat, { role: 'assistant' as const, engine: 'activity', text }].slice(-80);
}

export function planningHistory(chat: Chat[]) {
  return chat
    .filter((m) => m.engine !== 'activity')
    .slice(-6)
    .map((m) => ({ role: m.role, text: m.text.slice(0, 1000) }));
}

export function waitingForOffer(i: Item, now: number) {
  return i.status === 'waiting' && i.ownerKey && i.service && i.service.expires > now;
}

// With `now`, a task timed for later today is not due yet: its own reminder fires at that time.
export function followUps(items: Item[], today: string, now?: number) {
  return items.filter(
    (i) =>
      ['open', 'sent', 'waiting'].includes(i.status) &&
      i.due &&
      i.due <= today &&
      !(now !== undefined && i.kind === 'task' && i.date && i.time && start(i) > now),
  );
}

export function applyOffer<W extends History>(old: W, id: string, next: RequestInfo): W {
  const item = old.items.find((i) => i.id === id);
  if (
    !item?.service ||
    item.service.id !== next.id ||
    item.status !== 'waiting' ||
    next.version <= item.service.version
  )
    return old;
  const patch: Partial<Item> = { service: next };
  const offer = next.offer;
  const slot = offer
    ? offer.date + ' at ' + clock(offer.time) + ' IST for ' + offer.minutes + ' min · ₹' + offer.fee
    : '';
  let message: string;
  switch (next.phase) {
    case 'offered':
      if (!offer) return old;
      message = 'Provider offered ' + slot + (offer.note ? '\n' + offer.note : '');
      break;
    case 'countered':
      message = 'Your counteroffer · ' + next.response;
      break;
    case 'confirmed':
      if (!offer || !next.reference) return old;
      patch.status = 'booked';
      patch.date = offer.date;
      patch.time = offer.time;
      patch.minutes = offer.minutes;
      patch.receipt = next.reference;
      patch.due = '';
      message = 'Visit confirmed · ' + slot + '\nBooking reference · ' + next.reference;
      break;
    case 'declined':
      patch.status = 'done';
      patch.due = '';
      message = 'Request closed without a booking.';
      break;
    default:
      return old;
  }
  return {
    ...old,
    items: old.items.map((i) => (i === item ? { ...item, ...patch } : i)),
    chat: activity(old.chat, item.title + '\n' + message),
  };
}

export function googleResult(i: Item, receipt?: string): Partial<ActivityItem> {
  if (receipt)
    return {
      status: i.kind === 'email' ? 'sent' : 'booked',
      receipt,
      remote: true,
      googleUncertain: false,
    };
  return i.status === 'booked' ? { googleUncertain: true } : { status: 'uncertain' };
}
