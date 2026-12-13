import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deletionPlan, namesMatch, needsNameConfirmation } from '../src/lib/danger.ts';

test('membre d’un foyer à plusieurs : seul son compte part', () => {
  assert.equal(deletionPlan({ admin: false, members: 3, alsoHousehold: false }), 'account');
  assert.equal(deletionPlan({ admin: false, members: 3, alsoHousehold: true }), 'account');
});

test('admin : son compte seul, ou le foyer entier s’il le demande', () => {
  assert.equal(deletionPlan({ admin: true, members: 2, alsoHousehold: false }), 'account');
  assert.equal(deletionPlan({ admin: true, members: 2, alsoHousehold: true }), 'household');
});

test('dernier membre : le foyer est supprimé avec le compte', () => {
  assert.equal(deletionPlan({ admin: true, members: 1, alsoHousehold: false }), 'household');
  assert.equal(deletionPlan({ admin: false, members: 1, alsoHousehold: false }), 'household');
});

test('le nom du foyer n’est redemandé que si le foyer part', () => {
  assert.equal(needsNameConfirmation('household'), true);
  assert.equal(needsNameConfirmation('account'), false);
});

test('nom du foyer : identique aux espaces de bord près, casse comprise', () => {
  assert.equal(namesMatch('  Foyer exemple ', 'Foyer exemple'), true);
  assert.equal(namesMatch('foyer exemple', 'Foyer exemple'), false);
  assert.equal(namesMatch('Foyer', 'Foyer exemple'), false);
  assert.equal(namesMatch('', ''), false);
  assert.equal(namesMatch('Café', 'Café'), true);
});
