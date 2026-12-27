import test from 'node:test';
import assert from 'node:assert/strict';
import { codeStillGood, signInProblem } from '../lib/signin.ts';

const refused = (status: number) => Object.assign(new Error('Server words.'), { status });

test('a request that never reached the server gets words a person can act on', () => {
  for (const words of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'])
    assert.equal(signInProblem(new TypeError(words)), "Can't reach kalNahi. Check your connection and try again.");
});

test('an answer from the server keeps its own words', () => {
  for (const status of [400, 401, 403, 429, 503]) assert.equal(signInProblem(refused(status)), 'Server words.');
  assert.equal(signInProblem(undefined), 'Please retry.');
});

test('only a 429 for the address a code was last sent to leads back to the code step', () => {
  assert.equal(codeStillGood(refused(429), ' Priya@Example.org ', 'priya@example.org'), true);
  assert.equal(codeStillGood(refused(429), 'other@example.org', 'priya@example.org'), false);
  assert.equal(codeStillGood(refused(429), 'priya@example.org', ''), false);
  assert.equal(codeStillGood(refused(503), 'priya@example.org', 'priya@example.org'), false);
  assert.equal(codeStillGood(new TypeError('Failed to fetch'), 'priya@example.org', 'priya@example.org'), false);
});
