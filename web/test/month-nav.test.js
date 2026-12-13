import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canGo, clampMonth, emptyMonth, FORECAST_MONTHS, monthBounds, stepMonth } from '../src/lib/month-nav.ts';

test('bornes : premier mois avec une entrée, et un an de prévisions', () => {
  const bounds = monthBounds('2026-11', ['2026-06-15', '2026-03-01', '2027-02-01']);
  assert.deepEqual(bounds, { first: '2026-03', last: '2027-11' });
  assert.equal(FORECAST_MONTHS, 12);
});

test('foyer sans entrée passée : on ne remonte pas avant le mois courant', () => {
  assert.deepEqual(monthBounds('2026-11', []), { first: '2026-11', last: '2027-11' });
  assert.deepEqual(monthBounds('2026-11', ['2026-12-05']), { first: '2026-11', last: '2027-11' });
});

test('flèches : désactivées en bout de course', () => {
  const bounds = { first: '2026-03', last: '2027-11' };
  assert.equal(canGo('2026-03', -1, bounds), false);
  assert.equal(canGo('2026-04', -1, bounds), true);
  assert.equal(canGo('2027-11', 1, bounds), false);
  assert.equal(canGo('2027-10', 1, bounds), true);
});

test('mois voisin, y compris au changement d’année, sans sortir des bornes', () => {
  const bounds = { first: '2025-12', last: '2027-01' };
  assert.equal(stepMonth('2026-01', -1, bounds), '2025-12');
  assert.equal(stepMonth('2026-12', 1, bounds), '2027-01');
  assert.equal(stepMonth('2025-12', -1, bounds), '2025-12');
  assert.equal(stepMonth('2027-01', 1, bounds), '2027-01');
  assert.equal(clampMonth('2020-01', bounds), '2025-12');
  assert.equal(clampMonth('2030-01', bounds), '2027-01');
});

test('mois vide : des zéros, la limite du foyer, aucune alerte', () => {
  assert.deepEqual(emptyMonth('2026-02', 'EUR', 25000), {
    month: '2026-02', currency: 'EUR', expenseCents: 0, incomeCents: 0, limitCents: 25000,
    overLimit: false, approximate: false, rateDate: null, missingRates: false,
  });
  assert.equal(emptyMonth('2026-02', 'EUR', null).limitCents, null);
});
