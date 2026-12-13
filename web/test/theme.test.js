import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyColor, applyTheme, readColor, readTheme, saveColor, saveTheme } from '../src/lib/theme.ts';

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

test('suit le système sans choix enregistré ou avec une valeur inconnue', () => {
  assert.equal(readTheme(memoryStorage()), 'system');
  assert.equal(readTheme(memoryStorage({ 'kalende.theme': 'violet' })), 'system');
  assert.equal(readTheme(null), 'system');
});

test('garde le choix clair ou sombre, et l’oublie pour « Système »', () => {
  const storage = memoryStorage();
  saveTheme('dark', storage);
  assert.equal(readTheme(storage), 'dark');
  saveTheme('system', storage);
  assert.equal(storage.data.size, 0);
});

test('pose data-theme pour clair et sombre, le retire pour « Système »', () => {
  /** @type {{ dataset: DOMStringMap }} */
  const root = { dataset: {} };
  applyTheme('dark', root);
  assert.equal(root.dataset.theme, 'dark');
  applyTheme('light', root);
  assert.equal(root.dataset.theme, 'light');
  applyTheme('system', root);
  assert.equal('theme' in root.dataset, false);
});

test('un stockage bloqué ne casse rien', () => {
  const broken = { getItem() { throw new Error('bloqué'); }, setItem() { throw new Error('bloqué'); }, removeItem() { throw new Error('bloqué'); } };
  assert.equal(readTheme(broken), 'system');
  assert.doesNotThrow(() => saveTheme('dark', broken));
});

test('bleu roi par défaut ; indigo et océan gardés sur l’appareil, sans toucher au thème', () => {
  const storage = memoryStorage({ 'kalende.theme': 'dark' });
  assert.equal(readColor(storage), 'bleu');
  assert.equal(readColor(memoryStorage({ 'kalende.color': 'rose' })), 'bleu');
  assert.equal(readColor(null), 'bleu');
  saveColor('ocean', storage);
  assert.equal(readColor(storage), 'ocean');
  assert.equal(readTheme(storage), 'dark');
  saveColor('bleu', storage);
  assert.equal(storage.data.has('kalende.color'), false);
  /** @type {{ dataset: DOMStringMap }} */
  const root = { dataset: {} };
  applyColor('indigo', root);
  assert.equal(root.dataset.color, 'indigo');
  applyColor('bleu', root);
  assert.equal('color' in root.dataset, false);
});
