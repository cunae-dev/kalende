import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardinalPlural, toSortedFallback } from '../src/polyfills.ts';

test('cardinalPlural applique les règles FR (0 et 1 au singulier) et EN (1 seul)', () => {
  assert.equal(cardinalPlural(0, true), 'one');
  assert.equal(cardinalPlural(1, true), 'one');
  assert.equal(cardinalPlural(-1, true), 'one');
  assert.equal(cardinalPlural(2, true), 'other');

  assert.equal(cardinalPlural(0, false), 'other');
  assert.equal(cardinalPlural(1, false), 'one');
  assert.equal(cardinalPlural(-1, false), 'one');
  assert.equal(cardinalPlural(2, false), 'other');
});

test('toSortedFallback trie sans modifier le tableau d’origine', () => {
  const source = [10, 2, 1];
  assert.deepEqual(toSortedFallback(source, (a, b) => a - b), [1, 2, 10]);
  assert.deepEqual(source, [10, 2, 1]);
});
