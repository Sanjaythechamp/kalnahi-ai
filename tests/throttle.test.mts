import test from 'node:test';
import assert from 'node:assert/strict';
import { allow, giveBack, tracked } from '../lib/throttle.ts';

test('allow permits max calls per window per key', () => {
  assert.equal(allow('a', 2, 1000, 0), true);
  assert.equal(allow('a', 2, 1000, 10), true);
  assert.equal(allow('a', 2, 1000, 20), false);
  assert.equal(allow('b', 2, 1000, 20), true);
  assert.equal(allow('a', 2, 1000, 1001), true);
});

test('giveBack returns one place and ignores an unknown key', () => {
  assert.equal(allow('back', 2, 1000, 0), true);
  assert.equal(allow('back', 2, 1000, 1), true);
  giveBack('back');
  assert.equal(allow('back', 2, 1000, 2), true);
  assert.equal(allow('back', 2, 1000, 3), false);
  const before = tracked();
  giveBack('never seen');
  assert.equal(tracked(), before);
});

test('expired keys are removed at most once a minute and active limits survive', () => {
  const start = 1_000_000;
  allow('short', 1, 1000, start);
  allow('long', 1, 600_000, start);
  assert.equal(tracked(), 2);
  allow('early', 1, 1000, start + 30_000);
  assert.equal(tracked(), 3);
  allow('late', 1, 1000, start + 60_000);
  assert.equal(tracked(), 2);
  assert.equal(allow('long', 1, 600_000, start + 60_000), false);
});
