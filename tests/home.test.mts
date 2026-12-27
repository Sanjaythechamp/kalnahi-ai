import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, addDays, pretty, type Item } from '../lib/core.ts';
import { clipProblem, homeList, dayLabel, clockOf, joinSpoken } from '../lib/home.ts';

const task = (id: string, patch: Partial<Item> = {}): Item => ({
  ...empty('task'), id, title: 'Task ' + id, status: 'open', date: '', time: '', ...patch,
});
const ids = (items: Item[]) => items.map((i) => i.id);

test('homeList hides done tasks and puts dated ones first, soonest first', () => {
  const items = [
    task('A', { status: 'done', date: '2026-12-27', time: '08:00' }),
    task('B', { date: '2026-12-29', time: '09:00' }),
    task('C'),
    task('D', { date: '2026-12-28', time: '18:00' }),
    task('E', { date: '2026-12-28' }),
  ];
  assert.deepEqual(ids(homeList(items, '')), ['E', 'D', 'B', 'C']);
  assert.deepEqual(ids(items), ['A', 'B', 'C', 'D', 'E'], 'the stored order is untouched');
});

test('homeList keeps the given order for ties', () => {
  const at = { date: '2026-12-28', time: '10:00' };
  assert.deepEqual(ids(homeList([task('Z', at), task('Y'), task('X', at), task('W')], '')), ['Z', 'X', 'Y', 'W']);
});

test('homeList matches the title without regard to case or outer spaces', () => {
  const items = [task('A', { title: 'Email Priya' }), task('B', { title: 'Pay electricity bill' })];
  assert.deepEqual(ids(homeList(items, '  PRIYA ')), ['A']);
  assert.deepEqual(ids(homeList(items, '   ')), ['A', 'B']);
  assert.deepEqual(ids(homeList(items, 'rent')), []);
});

test('dayLabel names today, tomorrow and yesterday and is empty without a date', () => {
  const today = '2026-12-31';
  assert.equal(dayLabel(today, today), 'Today');
  assert.equal(dayLabel('2027-01-01', today), 'Tomorrow');
  assert.equal(dayLabel('2026-12-30', today), 'Yesterday');
  assert.equal(dayLabel(addDays(today, 2), today), pretty('2027-01-02'));
  assert.equal(dayLabel('', today), '');
});

test('clockOf counts minutes and pads the seconds', () => {
  assert.equal(clockOf(0), '0:00');
  assert.equal(clockOf(7), '0:07');
  assert.equal(clockOf(75), '1:15');
});

test('clipProblem tells an empty recording from an unusable file', () => {
  assert.equal(clipProblem(0, true), 'That was too short. Tap the microphone and speak.');
  assert.equal(clipProblem(0, false), 'Choose a nonempty clip under 5 MB.');
  for (const recorded of [true, false]) {
    assert.equal(clipProblem(5242881, recorded), 'Choose a nonempty clip under 5 MB.');
    assert.equal(clipProblem(5242880, recorded), '');
    assert.equal(clipProblem(1, recorded), '');
  }
});

test('joinSpoken adds what was heard to what is already typed', () => {
  assert.equal(joinSpoken('', '  hello '), 'hello');
  assert.equal(joinSpoken('Call mum', 'at 6'), 'Call mum at 6');
  assert.equal(joinSpoken('Call mum', '   '), 'Call mum');
  assert.equal(joinSpoken('x'.repeat(1599), 'yz').length, 1600);
});
