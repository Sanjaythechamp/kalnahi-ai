import test from 'node:test';
import assert from 'node:assert/strict';
import { isCallReviewRequest, summarizeCalls } from '../lib/calls.ts';

const number = '+1 (202) 555-0100';
const call = (time: number, type: string, duration = 0, phone = number) => ({
  number: phone,
  name: 'Sam',
  date: String(1700000000000 + time),
  type,
  duration: String(duration),
});

test('an answered call clears earlier misses, and newer misses remain due', () => {
  const { callbacks } = summarizeCalls([
    call(300, '3'),
    call(100, '3'),
    call(201, '3'),
    call(200, '1', 45, '+12025550100'),
    call(400, '2'),
  ]);
  assert.deepEqual(callbacks, [{ number: '+12025550100', name: 'Sam', count: 2, time: 1700000000300 }]);
  assert.deepEqual(summarizeCalls([call(100, '3'), call(101, '2', 8)]).callbacks, []);
});

test('restricted, withheld and invalid dial strings are never available to dial', () => {
  const summary = summarizeCalls([
    call(1, '3', 0, '-1'),
    call(2, '3', 0, '*123#'),
    { ...call(3, '3'), presentation: '2' },
  ]);
  assert.equal(summary.unidentified, 3);
  assert.deepEqual(summary.callbacks, []);
  assert.throws(() => summarizeCalls([{ ...call(4, '3'), date: '' }]), /valid date/);
  assert.deepEqual(summarizeCalls([]), { callbacks: [], unidentified: 0, latest: 0 });
});

test('routes questions about missed calls while preserving message and reminder instructions', () => {
  for (const query of [
    'Any missed calls?',
    'check is any call left or any miscall have tell me I willl call',
    'Missed calls',
    'Please show my pending calls',
    'Who called me?',
    'Did anyone call me?',
    'Who should I call back?',
  ]) {
    assert.equal(isCallReviewRequest(query), true, query);
  }
  for (const query of [
    'WhatsApp Priya saying I missed your call',
    'Email Sam about missed calls',
    'Remind me to check my missed calls',
    'Please call my plumber',
    'List my tasks',
  ]) {
    assert.equal(isCallReviewRequest(query), false, query);
  }
});
