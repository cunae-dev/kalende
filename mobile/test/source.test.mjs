import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { SOURCE_CODE_URL } from '../src/source.ts';
import { mFor } from '../src/texts.ts';

const mobileSrcDir = fileURLToPath(new URL('../src', import.meta.url));

function listSourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('SOURCE_CODE_URL pointe vers le dépôt GitHub public de Kalende', () => {
  assert.equal(SOURCE_CODE_URL, 'https://github.com/cunae-dev/kalende');
});

test('l’adresse du dépôt public n’est définie qu’une seule fois dans mobile/src', () => {
  const hits = [];
  for (const file of listSourceFiles(mobileSrcDir)) {
    const content = readFileSync(file, 'utf8');
    const count = content.split(SOURCE_CODE_URL).length - 1;
    if (count > 0) hits.push({ file, count });
  }
  assert.equal(hits.length, 1, `attendu 1 fichier contenant SOURCE_CODE_URL, trouvé : ${JSON.stringify(hits)}`);
  assert.ok(hits[0].file.endsWith('/source.ts'), `constante attendue dans source.ts, trouvé : ${hits[0].file}`);
  assert.equal(hits[0].count, 1);
});

test('Settings ouvre le code source dans le navigateur externe avec rôle lien et libellé accessible', () => {
  const settings = readFileSync(join(mobileSrcDir, 'screens/Settings.tsx'), 'utf8');
  assert.match(settings, /import\s*\{\s*SOURCE_CODE_URL\s*\}\s*from\s*'\.\.\/source'/);
  assert.match(settings, /Linking\.openURL\(SOURCE_CODE_URL\)/);
  assert.match(settings, /accessibilityRole="link"/);
  assert.match(settings, /accessibilityLabel=\{m\('settings\.sourceCodeLabel'\)\}/);
});

test('les libellés FR et EN du lien Code source sont alignés sur le web', () => {
  assert.equal(mFor('fr', 'settings.license'), 'Logiciel libre (AGPL-3.0)');
  assert.equal(mFor('fr', 'settings.sourceCode'), 'Code source');
  assert.match(mFor('fr', 'settings.sourceCodeLabel'), /Code source/);
  assert.match(mFor('fr', 'settings.sourceCodeLabel'), /navigateur/);

  assert.equal(mFor('en', 'settings.license'), 'Free software (AGPL-3.0)');
  assert.equal(mFor('en', 'settings.sourceCode'), 'Source code');
  assert.match(mFor('en', 'settings.sourceCodeLabel'), /Source code/);
  assert.match(mFor('en', 'settings.sourceCodeLabel'), /browser/);
});
