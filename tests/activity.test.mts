import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOffer,
  followUps,
  googleResult,
  planningHistory,
  waitingForOffer,
  type Chat,
} from '../app/activity.ts';
import { empty, scheduled, type Item, type RequestInfo } from '../lib/core.ts';

const info: RequestInfo = {
  id: 'req',
  title: 'Visit',
  details: '',
  phase: 'pending',
  version: 1,
  response: '',
  expires: 1000,
};
const item: Item = {
  ...empty('service'),
  title: info.title,
  id: '1',
  status: 'waiting',
  due: '2026-12-24',
  ownerKey: 'owner',
  providerKey: 'provider',
  service: info,
};
const offer = { date: '2026-12-26', time: '11:00', minutes: 60, fee: 350, note: 'Repair' };
const offered: RequestInfo = { ...info, offer, version: 2, phase: 'offered' };
const state = { items: [item], chat: [{ role: 'user', text: 'Book a visit' }] as Chat[] };

test('only newer offers on the same request update the history', () => {
  const first = applyOffer(state, item.id, offered);
  assert.match(first.chat.at(-1)!.text, /₹350/);
  assert.equal(applyOffer(first, item.id, offered), first);
  assert.equal(applyOffer(first, item.id, { ...offered, id: 'another', version: 3 }), first);
  const reply = applyOffer(first, item.id, {
    ...offered,
    phase: 'countered',
    response: 'Waive?',
    version: 3,
  });
  assert.match(reply.chat.at(-1)!.text, /Waive/);
  assert.equal(applyOffer(reply, item.id, offered), reply);
  assert.deepEqual(planningHistory(reply.chat), state.chat);
});
test('a delayed refresh or uncertain Google write leaves the visit booked', () => {
  const confirmed = applyOffer(state, item.id, {
    ...offered,
    phase: 'confirmed',
    version: 5,
    offer: { ...offer, fee: 0 },
    reference: 'KN-1',
  });
  assert.match(confirmed.chat.at(-1)!.text, /KN-1/);
  assert.equal(applyOffer(confirmed, item.id, offered), confirmed);
  const booking = confirmed.items[0];
  const uncertain = { ...booking, ...googleResult(booking) };
  assert.ok(uncertain.googleUncertain);
  assert.ok(scheduled(uncertain));
  assert.equal(uncertain.receipt, 'KN-1');
  assert.equal(uncertain.due, '');
  const synced = { ...uncertain, ...googleResult(uncertain, 'google-id') };
  assert.equal(synced.service?.reference, 'KN-1');
  assert.equal(synced.receipt, 'google-id');
  assert.ok(!synced.googleUncertain);
});
test('polling and review reminders respect expiry and task state', () => {
  assert.ok(waitingForOffer(item, 999));
  assert.ok(!waitingForOffer(item, 1000));
  assert.ok(!waitingForOffer({ ...item, status: 'done' }, 999));
  assert.equal(followUps([item], '2026-12-23').length, 0);
  assert.equal(followUps([item], '2026-12-24').length, 1);
  assert.equal(followUps([item, { ...item, status: 'done' }], '2026-12-25').length, 1);
  const timed: Item = { ...empty('task'), id: 't', status: 'open', title: 'Drink water', date: '2026-12-26', time: '21:39', due: '2026-12-26' };
  assert.equal(followUps([timed], '2026-12-26', Date.parse('2026-12-26T21:38:00+05:30')).length, 0);
  assert.equal(followUps([timed], '2026-12-26', Date.parse('2026-12-26T21:39:00+05:30')).length, 1);
  assert.equal(followUps([timed], '2026-12-27', Date.parse('2026-12-27T08:00:00+05:30')).length, 1);
});

test('patterns: best window, postponement, recovery plan and numbers-only facts', async () => {
  const { patterns, patternFacts, recoveryDates, localSummary, hourLabel } = await import('../lib/patterns.ts');
  const { empty, dayIST, addDays } = await import('../lib/core.ts');
  const now = Date.parse('2026-12-26T12:00:00+05:30');
  const today = dayIST(now);
  const at = (day: string, time: string) => Date.parse(day + 'T' + time + ':00+05:30');
  let n = 0;
  const item = (patch: object) => ({ ...empty('task'), id: 'id' + ++n, title: 'Private title ' + n, status: 'open', ...patch });
  const y = addDays(today, -1);
  const items = [
    item({ status: 'done', made: at(y, '09:00'), finished: at(y, '20:15') }),
    item({ status: 'done', made: at(y, '10:00'), finished: at(y, '21:40') }),
    item({ status: 'done', made: at(addDays(today, -2), '10:00'), finished: at(today, '09:05') }),
    item({ status: 'done' }),
    item({ due: addDays(today, -3), moved: 2 }),
    item({ due: y }),
    item({ due: y, moved: 1 }),
    item({ due: addDays(today, 2) }),
    item({ kind: 'email', status: 'draft' }),
    item({ kind: 'email', status: 'sent' }),
  ] as never[];
  const p = patterns(items, now);
  assert.equal(p.total, 10);
  assert.equal(p.done, 4);
  assert.equal(p.rate, 40);
  assert.equal(p.timed, 3);
  assert.deepEqual(p.window, { from: 20, count: 2 });
  assert.equal(hourLabel(20) + '-' + hourLabel(22) + '-' + hourLabel(0) + '-' + hourLabel(12), '8 PM-10 PM-12 AM-12 PM');
  assert.equal(p.sameDay, 2);
  assert.equal(p.postponed, 2);
  assert.equal(p.repeat, 1);
  assert.equal(p.streak, 2);
  assert.equal(p.missed.length, 3);
  assert.deepEqual(p.focus.map((i) => i.id), ['id5', 'id7']);
  assert.deepEqual(p.later.map((i) => i.id), ['id6']);
  assert.ok(p.insights.some((line) => /between 8 PM and 10 PM/.test(line)));
  assert.ok(p.insights.some((line) => /more than once/.test(line)));
  assert.ok(p.insights.some((line) => /tasks more consistently \(50%\) than emails \(0%\)/.test(line)));
  assert.deepEqual(recoveryDates(p, now), { id5: today, id7: today, id6: addDays(today, 1) });
  const facts = JSON.stringify(patternFacts(p));
  assert.doesNotMatch(facts, /Private title|id5/);
  assert.match(localSummary(p), /4 of 10/);
  const empty0 = patterns([], now);
  assert.equal(empty0.rate, 0);
  assert.deepEqual(empty0.insights, []);
  assert.match(localSummary(empty0), /few more tasks/);
});

test('the example pattern fills every part of the Patterns page at any time of day', async () => {
  const { patterns, sampleItems, localSummary } = await import('../lib/patterns.ts');
  for (const now of [Date.parse('2026-12-26T00:10:00+05:30'), Date.parse('2026-12-26T23:50:00+05:30')]) {
    const p = patterns(sampleItems(now), now);
    assert.deepEqual(p.window, { from: 10, count: 6 });
    assert.equal(p.streak, 4);
    assert.equal(p.repeat, 1);
    assert.equal(p.focus.length, 2);
    assert.equal(p.later.length, 1);
    assert.ok(p.insights.length >= 4);
    assert.match(localSummary(p), /10 AM to 12 PM/);
  }
});
