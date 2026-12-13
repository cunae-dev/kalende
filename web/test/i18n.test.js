import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import { en } from '../src/lib/i18n/en.ts';
import { fr } from '../src/lib/i18n/fr.ts';
import { locale, setLocale, t } from '../src/lib/i18n/index.ts';

/** @type {Record<string, string>} */
const EN = en;
/** @type {Record<string, string>} */
const FR = fr;
/** @param {string} text */
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('chaque langue a exactement les clés du français, avec les mêmes valeurs à remplacer', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
  for (const key of Object.keys(FR)) {
    assert.deepEqual(placeholders(EN[key]), placeholders(FR[key]), key);
    assert.ok(EN[key].trim(), `texte anglais vide : ${key}`);
  }
});

test('t() rend le français par défaut et remplace les valeurs', () => {
  assert.equal(locale(), 'fr');
  assert.equal(t('nav.accueil'), 'Accueil');
  assert.equal(t('summary.limitField', { currency: 'EUR' }), 'Limite mensuelle (EUR)');
  assert.equal(t('summary.limitField', { currency: 'EUR' }, 'en'), 'Monthly limit (EUR)');
});

test('une valeur oubliée reste visible au lieu de disparaître', () => {
  assert.equal(t('summary.limitField'), 'Limite mensuelle ({currency})');
});

test('setLocale change la langue des textes lus ensuite', () => {
  setLocale('en');
  try {
    assert.equal(t('header.logout'), 'Sign out');
  } finally {
    setLocale('fr');
  }
});

test('toute clé appelée dans le code existe dans le dictionnaire', () => {
  /** @type {string[]} */
  const files = [];
  /** @param {string} dir */
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(svelte|ts)$/.test(name)) files.push(path);
    }
  };
  walk(fileURLToPath(new URL('../src', import.meta.url)));
  const used = new Set();
  for (const file of files) {
    for (const m of readFileSync(file, 'utf8').matchAll(/\bt\('([\w.]+)'/g)) used.add(m[1]);
  }
  assert.ok(used.size > 0);
  for (const key of used) assert.ok(key in fr, `clé inconnue : ${key}`);
});
