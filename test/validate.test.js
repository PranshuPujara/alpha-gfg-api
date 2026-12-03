import test from 'node:test';
import assert from 'node:assert/strict';
import { intParam, difficultyParam, listParam, enumParam, handleParam, slugParam, queryText, problemFilters } from '../src/validate.js';

const bad = (fn) => assert.throws(fn, (e) => e.code === 'INVALID_PARAMETER' && e.status === 400);
test('intParam', () => {
  assert.equal(intParam(undefined, { name: 'p', min: 1, max: 9, def: 1 }), 1); assert.equal(intParam('5', { name: 'p', min: 1, max: 9, def: 1 }), 5);
  for (const v of ['0', '10', 'abc', '1.5', ['1', '2']]) bad(() => intParam(v, { name: 'p', min: 1, max: 9, def: 1 }));
});
test('difficultyParam: names, codes, csv, repeats, dedupe, sorted', () => {
  assert.deepEqual(difficultyParam('hard,Easy'), [0, 2]); assert.deepEqual(difficultyParam(['medium', '1', 'basic']), [-1, 1]); assert.deepEqual(difficultyParam(undefined), []);
  bad(() => difficultyParam('impossible')); bad(() => difficultyParam('7'));
});
test('listParam / enumParam / text', () => {
  assert.deepEqual(listParam('Sorting, Graph,Sorting', 't'), ['Sorting', 'Graph']);
  bad(() => listParam(Array.from({ length: 11 }, (_, i) => 'x' + i), 't')); bad(() => listParam('x'.repeat(61), 't'));
  assert.equal(enumParam(undefined, 's', ['a', 'b'], 'a'), 'a'); bad(() => enumParam('c', 's', ['a', 'b'], 'a'));
  assert.equal(queryText(' hi '), 'hi'); bad(() => queryText(undefined)); bad(() => queryText('  ')); bad(() => queryText('x'.repeat(101)));
});
test('handle / slug reject path tricks', () => {
  assert.equal(handleParam('user_1.x-y'), 'user_1.x-y'); assert.equal(slugParam('a-b-123'), 'a-b-123');
  for (const v of ['', '../x', 'a b', 'a/b', 'x'.repeat(61)]) bad(() => handleParam(v));
  for (const v of ['', 'a/b', '..', 'a?b']) bad(() => slugParam(v));
});
test('problemFilters accepts aliases', () => {
  assert.deepEqual(problemFilters({ difficulty: 'easy', topic: 'Sorting', company: 'Amazon' }), { difficulty: [0], topics: ['Sorting'], companies: ['Amazon'] });
});
