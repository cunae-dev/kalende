import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import ts from 'typescript';

// Textes visibles côté serveur (0.9.7) : plus de « foyer » dans ce que lit une personne (commandes
// serveur, messages de démarrage, erreurs des routes). Seules les chaînes sont lues : les
// commentaires peuvent garder le mot, et les noms techniques (household, /household, tables,
// migrations) ne sont pas concernés.
const src = new URL('../src/', import.meta.url);
const files = [
  'cli.ts',
  'admin.ts',
  'startup.ts',
  'mode.ts',
  ...readdirSync(new URL('routes/', src)).filter((name) => name.endsWith('.ts')).map((name) => `routes/${name}`),
];

/** Toutes les chaînes du source : littéraux, gabarits et leurs morceaux. */
function strings(source: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateLiteralToken(node)) {
      found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true));
  return found;
}

// Nom d'une migration déjà appliquée (002_multi_foyer.sql) : identifiant technique, pas un texte.
const visible = (text: string) => text.replace(/\b\d{3}_[a-z0-9_]+\.sql\b/gi, '');

describe('textes visibles du serveur', () => {
  it('le relevé lit les chaînes et ignore les commentaires', () => {
    const sample = "// un foyer\nthrow new Error('Nom du foyer');\nconst a = `${x} foyers`;\nconst b = '001_foyer.sql';";
    assert.deepEqual(strings(sample).map(visible).filter((text) => /foyer/.test(text)), ['Nom du foyer', ' foyers']);
    assert.ok(strings(readFileSync(new URL('cli.ts', src), 'utf8')).some((text) => text.startsWith('Espace « ')));
  });

  it('aucun message des commandes, du démarrage ni des routes ne parle de « foyer »', () => {
    for (const file of files) {
      for (const text of strings(readFileSync(new URL(file, src), 'utf8'))) {
        assert.doesNotMatch(visible(text), /foyer/i, `${file} : ${text}`);
      }
    }
  });

  it('la référence de l’API (openapi.yaml, publiée sur la doc) ne parle pas de « foyer »', () => {
    // Aucun nom technique ne contient « foyer » : tout le fichier est lu, descriptions comprises.
    const lines = readFileSync(new URL('../../docs/api/openapi.yaml', import.meta.url), 'utf8').split('\n');
    lines.forEach((line, index) => assert.doesNotMatch(line, /foyer/i, `openapi.yaml:${index + 1}`));
  });
});
