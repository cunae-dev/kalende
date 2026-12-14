import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import de from '../src/lib/i18n/messages/de.json' with { type: 'json' };
import { locale, localeNames, locales, setLocale, t } from '../src/lib/i18n/index.ts';

const messages = new URL('../src/lib/i18n/messages/', import.meta.url);
/** @param {string} lang @returns {Record<string, string>} */
const read = (lang) => JSON.parse(readFileSync(new URL(`${lang}.json`, messages), 'utf8'));
const fr = read('fr');
const en = read('en');
/** @param {string} text */
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('un fichier de textes par langue proposée, et inversement', () => {
  assert.deepEqual(readdirSync(messages).sort(), locales.map((lang) => `${lang}.json`).sort());
  assert.deepEqual(Object.keys(localeNames).sort(), [...locales].sort());
});

test('l’anglais, langue de repli, a exactement les clés du français', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
  for (const key of Object.keys(fr)) assert.ok(en[key].trim(), `texte anglais vide : ${key}`);
});

// Weblate écrit ces fichiers : un texte peut manquer, mais jamais une clé inconnue ni une valeur perdue.
test('chaque langue : clés connues et mêmes valeurs à remplacer que le français', () => {
  for (const lang of locales) {
    for (const [key, text] of Object.entries(read(lang))) {
      assert.ok(key in fr, `${lang} : clé inconnue ${key}`);
      if (text) assert.deepEqual(placeholders(text), placeholders(fr[key]), `${lang} : ${key}`);
    }
  }
});

test('un texte absent ou vide passe par l’anglais', () => {
  /** @type {Record<string, string | undefined>} Même objet que celui lu par t(). */
  const texts = de;
  const saved = texts['nav.accueil'];
  try {
    for (const missing of ['', undefined]) {
      texts['nav.accueil'] = missing;
      assert.equal(t('nav.accueil', {}, 'de'), 'Home');
    }
  } finally {
    texts['nav.accueil'] = saved;
  }
  assert.equal(t('nav.accueil', {}, 'de'), 'Start');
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
