import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import en from '../src/lib/i18n/messages/en.json' with { type: 'json' };
import fr from '../src/lib/i18n/messages/fr.json' with { type: 'json' };
import { sourceCodeUrl } from '../src/lib/source.ts';

const src = fileURLToPath(new URL('../src', import.meta.url));
const settings = readFileSync(join(src, 'lib/Settings.svelte'), 'utf8');

/** @param {string} dir @returns {string[]} */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

test('lien « Code source » (AGPL §13, #89) : dépôt public, en HTTPS', () => {
  assert.equal(sourceCodeUrl, 'https://github.com/cunae-dev/kalende');
});

test('l’adresse du dépôt n’est écrite qu’une fois, dans source.ts', () => {
  const holders = files(src).filter((file) => readFileSync(file, 'utf8').includes('github.com/cunae-dev/kalende'));
  assert.deepEqual(holders.map((file) => file.slice(src.length + 1)), ['lib/source.ts']);
});

test('les paramètres ouvrent le code source dans un nouvel onglet, sans lien vers la page d’origine', () => {
  const link = settings.match(/<a href=\{sourceCodeUrl\}[^>]*>/)?.[0];
  assert.ok(link, 'lien vers sourceCodeUrl absent de Settings.svelte');
  assert.match(link, /target="_blank"/);
  assert.match(link, /rel="noopener"/);
  // Un vrai lien <a href> : atteint au clavier (Tab) et ouvert avec Entrée, sans code en plus.
  assert.doesNotMatch(link, /tabindex="-1"/);
  assert.match(settings, /t\('settings\.newTab'\)/, 'le nouvel onglet est annoncé aux lecteurs d’écran');
});

test('libellés traduits en français et en anglais', () => {
  assert.equal(fr['settings.sourceCode'], 'Code source');
  assert.equal(en['settings.sourceCode'], 'Source code');
  assert.match(fr['settings.newTab'], /nouvel onglet/);
  assert.match(en['settings.newTab'], /new tab/);
});
