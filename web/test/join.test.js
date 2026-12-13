import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/lib/api.ts';
import { canConfirm, maybeJoined, retryable, unknownOutcome } from '../src/lib/join.ts';

/** @param {'leave' | 'delete_household' | 'last_admin'} outcome @returns {import('../src/lib/api.ts').JoinPreview} */
const preview = (outcome) =>
  ({ householdName: 'Espace B', currentHouseholdName: 'Espace A', role: 'user', outcome, removedIncomes: 0 });

test('panne passagère : réessai proposé ; refus de l’API : non', () => {
  for (const cause of [new TypeError('fetch failed'), new ApiError(503), new ApiError(429), new ApiError(408)]) assert.equal(retryable(cause), true);
  for (const cause of [new ApiError(422, 'invalid_token'), new ApiError(409, 'wrong_account'), new ApiError(401)]) assert.equal(retryable(cause), false);
});

test('confirmation : case exigée avant suppression, jamais pour le dernier admin', () => {
  assert.equal(canConfirm(undefined, true), false);
  assert.equal(canConfirm(preview('leave'), false), true);
  assert.equal(canConfirm(preview('delete_household'), false), false);
  assert.equal(canConfirm(preview('delete_household'), true), true);
  assert.equal(canConfirm(preview('last_admin'), true), false);
});

test('réponse perdue puis lien refusé : issue inconnue, jamais un succès', () => {
  const used = new ApiError(422, 'invalid_token');
  assert.equal(maybeJoined(true, used), true);
  // Sans confirmation partie, ou avec un autre refus, l'erreur de l'API suffit.
  assert.equal(maybeJoined(false, used), false);
  assert.equal(maybeJoined(true, new ApiError(409, 'wrong_account')), false);
  assert.equal(maybeJoined(true, new TypeError('fetch failed')), false);
});

test('seule une confirmation sans réponse claire a pu aboutir', () => {
  for (const cause of [new TypeError('fetch failed'), new ApiError(502), new ApiError(408)]) assert.equal(unknownOutcome(cause), true);
  for (const cause of [new ApiError(429), new ApiError(422, 'invalid_token'), new ApiError(409, 'last_admin')]) assert.equal(unknownOutcome(cause), false);
});
