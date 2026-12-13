import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effectiveScope, inScope, monthFigures, readScopeFilter, saveScopeFilter } from '../src/lib/scope.ts';

/** @param {Record<string, string>} initial */
function memoryStorage(initial = {}) {
  /** @type {Map<string, string>} */
  const data = new Map(Object.entries(initial));
  return {
    /** @param {string} key */
    getItem: (key) => data.get(key) ?? null,
    /** @param {string} key @param {string} value */
    setItem: (key, value) => data.set(key, value),
    /** @param {string} key */
    removeItem: (key) => data.delete(key),
    data,
  };
}

test('filtre : « Tout » par défaut, avec une valeur inconnue ou sans stockage', () => {
  assert.equal(readScopeFilter(memoryStorage()), 'all');
  assert.equal(readScopeFilter(memoryStorage({ 'kalende.scope-filter': 'mixte' })), 'all');
  assert.equal(readScopeFilter(null), 'all');
});

test('filtre gardé pour la session ; « Tout » efface la clé', () => {
  const storage = memoryStorage();
  saveScopeFilter('professional', storage);
  assert.equal(readScopeFilter(storage), 'professional');
  saveScopeFilter('personal', storage);
  assert.equal(readScopeFilter(storage), 'personal');
  saveScopeFilter('all', storage);
  assert.equal(storage.data.size, 0);
  assert.equal(readScopeFilter(storage), 'all');
});

test('option pro/perso coupée : le filtre ne s’applique pas', () => {
  assert.equal(effectiveScope('professional', false), 'all');
  assert.equal(effectiveScope('professional', true), 'professional');
});

test('lignes du périmètre : sans marqueur = perso', () => {
  const pro = { professional: true };
  const perso = { professional: false };
  const old = {};
  assert.deepEqual([pro, perso, old].map((item) => inScope(item, 'all')), [true, true, true]);
  assert.deepEqual([pro, perso, old].map((item) => inScope(item, 'professional')), [true, false, false]);
  assert.deepEqual([pro, perso, old].map((item) => inScope(item, 'personal')), [false, true, true]);
});

test('chiffres du mois : ceux du serveur pour le périmètre, le total du foyer pour « Tout »', () => {
  const month = {
    expenseCents: 12000, incomeCents: 300000,
    byScope: { personal: { expenseCents: 9000, incomeCents: 200000 }, professional: { expenseCents: 3000, incomeCents: 100000 } },
  };
  assert.deepEqual(monthFigures(month, 'all'), { expenseCents: 12000, incomeCents: 300000 });
  assert.deepEqual(monthFigures(month, 'personal'), { expenseCents: 9000, incomeCents: 200000 });
  assert.deepEqual(monthFigures(month, 'professional'), { expenseCents: 3000, incomeCents: 100000 });
  // Sans byScope (option coupée côté serveur) : le total, jamais un zéro inventé.
  assert.deepEqual(monthFigures({ expenseCents: 5, incomeCents: 7 }, 'professional'), { expenseCents: 5, incomeCents: 7 });
});
