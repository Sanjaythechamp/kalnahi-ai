import { addDays, dayIST, empty, kinds, labels, type Item } from './core.ts';

// Everything here is computed on the device from the person's own tasks.
// made, finished and moved are recorded by the app from the day this feature shipped,
// so older tasks count towards totals but not towards timing.
export type Pattern = {
  total: number;
  done: number;
  pending: number;
  rate: number;
  timed: number;
  window?: { from: number; count: number };
  sameDay: number;
  postponed: number;
  repeat: number;
  streak: number;
  byKind: { kind: Item['kind']; total: number; done: number; rate: number }[];
  missed: Item[];
  focus: Item[];
  later: Item[];
  insights: string[];
};

const hourIST = (ms: number) => new Date(ms + 19800000).getUTCHours();
export const hourLabel = (hour: number) => {
  const h = ((hour % 24) + 24) % 24;
  return (h % 12 || 12) + ' ' + (h < 12 ? 'AM' : 'PM');
};
const percent = (part: number, whole: number) => (whole ? Math.round((100 * part) / whole) : 0);
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');

export function patterns(items: Item[], now = Date.now()): Pattern {
  const today = dayIST(now);
  const finished = items.filter((i) => i.status === 'done');
  const timed = finished.filter((i) => i.finished);
  const total = items.length;

  // Busiest two-hour stretch for finishing things.
  const hours = Array<number>(24).fill(0);
  for (const i of timed) hours[hourIST(i.finished!)]++;
  let window: Pattern['window'];
  if (timed.length >= 3) {
    for (let h = 0; h < 24; h++) {
      const count = hours[h] + hours[(h + 1) % 24];
      if (!window || count > window.count) window = { from: h, count };
    }
  }

  const sameDay = timed.filter((i) => i.made && dayIST(i.made) === dayIST(i.finished!)).length;
  const postponed = items.filter((i) => (i.moved || 0) > 0).length;
  const repeat = items.filter((i) => (i.moved || 0) > 1).length;

  const days = new Set(timed.map((i) => dayIST(i.finished!)));
  let streak = 0;
  for (let day = days.has(today) ? today : addDays(today, -1); days.has(day); day = addDays(day, -1)) streak++;

  const byKind = kinds
    .map((kind) => {
      const all = items.filter((i) => i.kind === kind);
      const done = all.filter((i) => i.status === 'done').length;
      return { kind, total: all.length, done, rate: percent(done, all.length) };
    })
    .filter((k) => k.total > 0);

  // Recovery: dated work that slipped past its day. Oldest and most-postponed first.
  const missed = items
    .filter((i) => i.status !== 'done' && i.due && i.due < today)
    .sort((a, b) => a.due!.localeCompare(b.due!) || (b.moved || 0) - (a.moved || 0));
  const focus = missed.slice(0, 2);
  const later = missed.slice(2);

  const insights: string[] = [];
  if (window && window.count >= 2)
    insights.push(
      'You finish most things between ' +
        hourLabel(window.from) +
        ' and ' +
        hourLabel(window.from + 2) +
        ' (' +
        window.count +
        ' of ' +
        timed.length +
        ' tracked tasks).',
    );
  if (timed.length >= 3 && sameDay)
    insights.push(
      sameDay === timed.length
        ? 'You finished every tracked task on the day you created it.'
        : sameDay + ' of ' + timed.length + ' tracked tasks were finished the same day you created them.',
    );
  if (repeat)
    insights.push(
      'You moved ' + plural(postponed, 'task') + ' to a later day, ' + repeat + ' of them more than once.',
    );
  else if (postponed >= 2 && postponed * 3 >= total)
    insights.push('You moved ' + postponed + ' of your ' + total + ' tasks to a later day.');
  const rated = byKind.filter((k) => k.total >= 2).sort((a, b) => b.rate - a.rate);
  if (rated.length >= 2 && rated[0].rate - rated.at(-1)!.rate >= 25)
    insights.push(
      'You complete ' +
        labels[rated[0].kind].toLowerCase() +
        's more consistently (' +
        rated[0].rate +
        '%) than ' +
        labels[rated.at(-1)!.kind].toLowerCase() +
        's (' +
        rated.at(-1)!.rate +
        '%).',
    );
  if (streak >= 2) insights.push('You have completed something ' + streak + ' days in a row.');
  if (missed.length)
    insights.push(plural(missed.length, 'dated task') + ' slipped past ' + (missed.length === 1 ? 'its' : 'their') + ' day.');

  return {
    total,
    done: finished.length,
    pending: total - finished.length,
    rate: percent(finished.length, total),
    timed: timed.length,
    window,
    sameDay,
    postponed,
    repeat,
    streak,
    byKind,
    missed,
    focus,
    later,
    insights,
  };
}

// Numbers only. This is all that leaves the device when the person asks for an AI summary.
export function patternFacts(p: Pattern) {
  return {
    total: p.total,
    done: p.done,
    rate: p.rate,
    timed: p.timed,
    bestHour: p.window && p.window.count >= 2 ? p.window.from : -1,
    bestHourCount: p.window?.count ?? 0,
    sameDay: p.sameDay,
    postponed: p.postponed,
    repeat: p.repeat,
    streak: p.streak,
    missed: p.missed.length,
    kinds: p.byKind.map((k) => ({ kind: k.kind, total: k.total, done: k.done })),
  };
}

// Used when Sarvam is not connected. Plain, kind and based only on the numbers.
export function localSummary(p: Pattern) {
  if (p.total < 3) return 'Create and finish a few more tasks and your working style will show up here.';
  const parts: string[] = [];
  parts.push(
    p.rate >= 70
      ? 'You are a finisher: ' + p.done + ' of ' + p.total + ' tasks are complete.'
      : p.rate >= 40
        ? 'You keep things moving: ' + p.done + ' of ' + p.total + ' tasks are complete.'
        : 'You start more than you finish right now: ' + p.done + ' of ' + p.total + ' tasks are complete.',
  );
  if (p.window && p.window.count >= 2)
    parts.push(
      'Your best stretch is ' + hourLabel(p.window.from) + ' to ' + hourLabel(p.window.from + 2) + ', so keep important work there.',
    );
  if (p.repeat) parts.push('A few tasks keep getting pushed. Try splitting them into a smaller first step.');
  else if (p.missed.length) parts.push('Pick one or two overdue tasks for today and let the rest wait.');
  else parts.push('Nothing is overdue, which is a good place to be.');
  return parts.join(' ');
}

// Spread the overflow two per day from tomorrow so a missed day does not become an impossible one.
export function recoveryDates(p: Pattern, now = Date.now()) {
  const today = dayIST(now);
  const dates: Record<string, string> = {};
  p.focus.forEach((i) => (dates[i.id] = today));
  p.later.forEach((i, n) => (dates[i.id] = addDays(today, 1 + Math.floor(n / 2))));
  return dates;
}

// Made-up tasks for the example on the Patterns page. They are shown, never saved.
export function sampleItems(now = Date.now()): Item[] {
  const today = dayIST(now);
  const at = (ago: number, time: string) => Date.parse(addDays(today, -ago) + 'T' + time + ':00+05:30');
  const item = (n: number, title: string, rest: Partial<Item>): Item => ({
    ...empty(),
    id: 'sample' + n,
    status: 'open',
    title,
    ...rest,
  });
  const done = (n: number, title: string, made: number, finished: number, rest: Partial<Item> = {}) =>
    item(n, title, { status: 'done', made, finished, ...rest });
  return [
    done(1, 'Pay electricity bill', at(1, '09:40'), at(1, '10:30')),
    done(2, 'Send invoice to client', at(1, '10:05'), at(1, '11:10')),
    done(3, 'Book train tickets', at(2, '09:15'), at(2, '10:45')),
    done(4, 'Call the bank about the card', at(3, '18:00'), at(2, '16:20')),
    done(5, 'Renew gym membership', at(3, '08:50'), at(3, '11:05')),
    done(6, 'Reply to landlord', at(4, '20:30'), at(3, '10:15'), { kind: 'email' }),
    done(7, 'Submit expense report', at(4, '09:30'), at(4, '10:50')),
    item(8, 'File income tax papers', { made: at(6, '12:00'), due: addDays(today, -3), moved: 3 }),
    item(9, 'Clean the balcony', { made: at(4, '19:00'), due: addDays(today, -2), moved: 1 }),
    item(10, 'Email college for transcript', { kind: 'email', status: 'draft', made: at(2, '13:00'), due: addDays(today, -1) }),
    item(11, 'Plan the weekend trip', { made: at(1, '21:00'), due: addDays(today, 2) }),
  ];
}
