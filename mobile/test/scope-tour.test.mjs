import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  effectiveScope, inScope, monthFigures, readTourDone, saveTourDone, scopeFilters, tourSteps,
} from '../src/shared.ts';

test('les helpers scope ré-exportés filtrent selon l’option pro/perso du foyer', () => {
  assert.deepEqual(scopeFilters, ['all', 'personal', 'professional']);
  assert.equal(effectiveScope('professional', false), 'all');
  assert.equal(effectiveScope('professional', true), 'professional');

  assert.equal(inScope({ professional: true }, 'all'), true);
  assert.equal(inScope({ professional: true }, 'personal'), false);
  assert.equal(inScope({ professional: true }, 'professional'), true);
  assert.equal(inScope({}, 'personal'), true);

  const month = {
    expenseCents: 4000,
    incomeCents: 200000,
    byScope: {
      personal: { expenseCents: 2500, incomeCents: 180000 },
      professional: { expenseCents: 1500, incomeCents: 20000 },
    },
  };
  assert.deepEqual(monthFigures(month, 'all'), { expenseCents: 4000, incomeCents: 200000 });
  assert.deepEqual(monthFigures(month, 'personal'), { expenseCents: 2500, incomeCents: 180000 });
  assert.deepEqual(monthFigures(month, 'professional'), { expenseCents: 1500, incomeCents: 20000 });
});

test('les helpers tour ré-exportés mémorisent la visite par compte', () => {
  assert.deepEqual(tourSteps.map((step) => step.section), ['accueil', 'revenus']);

  const map = new Map();
  const storage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
  };
  assert.equal(readTourDone('u1', storage), false);
  saveTourDone('u1', storage);
  assert.equal(readTourDone('u1', storage), true);
  assert.equal(readTourDone('u2', storage), false);
});
