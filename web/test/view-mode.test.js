import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readViewMode, saveViewMode, toggleView } from '../src/lib/view-mode.ts';

/** @param {Record<string, string>} initial */
function memoryStorage(initial = {}) {
  /** @type {Map<string, string>} */
  const data = new Map(Object.entries(initial));
  return {
    /** @param {string} key */
    getItem: (key) => data.get(key) ?? null,
    /** @param {string} key @param {string} value */
    setItem: (key, value) => data.set(key, value),
    data,
  };
}

test('liste par défaut, sans choix enregistré ou avec une valeur inconnue', () => {
  assert.equal(readViewMode(memoryStorage()), 'list');
  assert.equal(readViewMode(memoryStorage({ 'kalende.commitments-view': 'tableau' })), 'list');
  assert.equal(readViewMode(null), 'list');
});

test('garde le choix de grille sur l’appareil', () => {
  const storage = memoryStorage();
  saveViewMode('grid', storage);
  assert.equal(readViewMode(storage), 'grid');
  saveViewMode('list', storage);
  assert.equal(readViewMode(storage), 'list');
});

test('la bascule passe de l’un à l’autre', () => {
  assert.equal(toggleView('list'), 'grid');
  assert.equal(toggleView('grid'), 'list');
});

test('un stockage bloqué ne casse rien', () => {
  const blocked = {
    getItem() { throw new Error('bloqué'); },
    setItem() { throw new Error('bloqué'); },
  };
  assert.equal(readViewMode(blocked), 'list');
  saveViewMode('grid', blocked);
});
