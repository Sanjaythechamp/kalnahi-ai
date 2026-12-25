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
});
