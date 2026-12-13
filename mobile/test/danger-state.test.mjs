import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/shared.ts';
import { canPurgeHousehold, deleteSheetState, wrongPassword } from '../src/danger-state.ts';

test('suppression bloquée tant que la liste des membres charge ou échoue (fail-closed)', () => {
  const loading = deleteSheetState({
    admin: false, members: undefined, alsoHousehold: false,
    householdName: 'Mon foyer', name: '', password: 'mot-de-passe-long',
  });
  assert.equal(loading.status, 'loading');
  assert.equal(loading.canDelete, false);

  const failed = deleteSheetState({
    admin: true, members: null, alsoHousehold: false,
    householdName: 'Mon foyer', name: 'Mon foyer', password: 'mot-de-passe-long',
  });
  assert.equal(failed.status, 'error');
  assert.equal(failed.canDelete, false);
});

test('dernier membre : exige le nom du foyer et le mot de passe', () => {
  const missingName = deleteSheetState({
    admin: false, members: 1, alsoHousehold: false,
    householdName: 'Mon foyer', name: '', password: 'mot-de-passe-long',
  });
  assert.equal(missingName.status, 'ready');
  assert.equal(missingName.lastMember, true);
  assert.equal(missingName.plan, 'household');
  assert.equal(missingName.needsName, true);
  assert.equal(missingName.canDelete, false);

  const confirmed = deleteSheetState({
    admin: false, members: 1, alsoHousehold: false,
    householdName: 'Mon foyer', name: '  Mon foyer ', password: 'mot-de-passe-long',
  });
  assert.equal(confirmed.canDelete, true);
});

test('nom de foyer vide : refuse suppression foyer et purge', () => {
  const emptyHousehold = deleteSheetState({
    admin: true, members: 1, alsoHousehold: true,
    householdName: '', name: '', password: 'mot-de-passe-long',
  });
  assert.equal(emptyHousehold.canDelete, false);
  assert.equal(canPurgeHousehold({ householdName: '', name: '', password: 'mot-de-passe-long' }), false);
  assert.equal(canPurgeHousehold({ householdName: 'Foyer', name: 'Foyer', password: '' }), false);
  assert.equal(canPurgeHousehold({ householdName: 'Foyer', name: 'Foyer', password: 'secret' }), true);
});

test('wrongPassword reconnaît les réponses 422 invalid_password seulement', () => {
  assert.equal(wrongPassword(new ApiError(422, 'invalid_password')), true);
  assert.equal(
    wrongPassword(new ApiError(422, 'validation_failed', [{ field: 'password', code: 'invalid_password', message: 'incorrect' }])),
    true,
  );
  assert.equal(wrongPassword(new ApiError(422, 'last_admin')), false);
  assert.equal(wrongPassword(new Error('network')), false);
});
