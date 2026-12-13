import assert from 'node:assert/strict';
import { test } from 'node:test';
import { revisionActions } from '../src/lib/revision-actions.ts';

test('un membre corrige un ancien prix sans pouvoir le supprimer', () => {
  assert.deepEqual(revisionActions(false, 0), { correct: true, remove: false });
  assert.deepEqual(revisionActions(false, 2), { correct: true, remove: false });
});

test('l’admin supprime un ancien prix, jamais le premier', () => {
  assert.deepEqual(revisionActions(true, 0), { correct: true, remove: false });
  assert.deepEqual(revisionActions(true, 1), { correct: true, remove: true });
});
