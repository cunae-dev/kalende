// Publication du code sur GitHub (#89, #132) : garde-fou sur tout ce que « git archive » exporterait,
// c'est-à-dire les fichiers du dépôt moins les chemins export-ignore de .gitattributes. Échoue sur une
// adresse ou un serveur interne, un prénom ou nom de l'équipe, ou un secret écrit en dur.
// Sans git (image node alpine de la CI), les fichiers sont parcourus sur le disque, hors fichiers générés.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { INTERNAL_DOMAINS, INTERNAL_SERVERS, PEOPLE, digest, forbiddenWords } from '../../doc/scripts/mots-internes.mts';

const root = new URL('../../', import.meta.url);
const rootPath = root.pathname;

// Ce que .gitignore écarte : jamais dans le dépôt, donc jamais exporté.
const GENERATED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.svelte-kit', 'coverage', '.docusaurus', '.npm', '.sonar', '.expo']);
const isGeneratedFile = (name: string) => name === 'sbom.cdx.json' || (name.startsWith('.env') && name !== '.env.example');

function repositoryFiles(): string[] {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: rootPath, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean);
  } catch {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(new URL(dir, root), { withFileTypes: true })) {
        if (entry.isDirectory()) { if (!GENERATED_DIRS.has(entry.name)) walk(`${dir}${entry.name}/`); }
        else if (entry.isFile() && !isGeneratedFile(entry.name)) files.push(`${dir}${entry.name}`);
      }
    };
    walk('');
    return files;
  }
}

/** Règles export-ignore de .gitattributes : chemin d'un fichier ou d'un dossier (tout son contenu), nom seul
 * (à tout niveau) ou dossier/**. */
function exportIgnoreRules(): ((path: string) => boolean)[] {
  return readFileSync(new URL('.gitattributes', root), 'utf8').split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && line.split(/\s+/).includes('export-ignore'))
    .map((line) => {
      const pattern = line.split(/\s+/)[0]!;
      if (pattern.endsWith('/**') && !pattern.slice(0, -3).includes('*')) {
        const dir = pattern.slice(0, -2);
        return (path: string) => path.startsWith(dir);
      }
      assert.doesNotMatch(pattern, /[*?[\]!]/, `.gitattributes : motif « ${pattern} » non pris en charge par ce test`);
      return pattern.includes('/')
        ? (path: string) => path === pattern || path.startsWith(`${pattern}/`)
        : (path: string) => path.split('/').includes(pattern);
    });
}

const rules = exportIgnoreRules();
const exported = repositoryFiles().filter((path) => !rules.some((ignored) => ignored(path))).sort();

const SECRETS: [string, RegExp][] = [
  ['jeton GitLab', /glpat-[A-Za-z0-9_-]{20,}/],
  ['jeton GitHub', /\bgh[pousr]_[A-Za-z0-9]{36}\b/],
  ['jeton GitHub', /\bgithub_pat_[A-Za-z0-9_]{22,}/],
  ['clé AWS', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  // Une clé privée écrite en dur : l'en-tête suivi du contenu. Une clé assemblée à l'exécution (en-tête
  // seul dans une chaîne, comme dans webhook-https.test.ts) n'est pas visée.
  ['clé privée', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:\\[rn]|\s)*[A-Za-z0-9+/]{40}/],
];
const INTERNAL_PATHS = /\/opt\/stacks\b/;

function problemsIn(path: string, text: string): string[] {
  const problems: string[] = [];
  const words = (line: string) => [
    ...forbiddenWords(line, INTERNAL_DOMAINS, INTERNAL_SERVERS).map((word) => `nom interne « ${word} »`),
    ...forbiddenWords(line, PEOPLE).map((word) => `nom de l'équipe « ${word} »`),
  ];
  for (const found of words(path)) problems.push(`${path} (chemin) : ${found}`);
  // Un premier passage sur tout le texte ; le détail ligne par ligne seulement en cas de doute.
  const suspect = forbiddenWords(text, INTERNAL_DOMAINS, INTERNAL_SERVERS, PEOPLE).length > 0
    || INTERNAL_PATHS.test(text) || SECRETS.some(([, pattern]) => pattern.test(text));
  if (!suspect) return problems;
  text.split('\n').forEach((line, index) => {
    const where = `${path}:${index + 1}`;
    for (const found of words(line)) problems.push(`${where} : ${found}`);
    if (INTERNAL_PATHS.test(line)) problems.push(`${where} : chemin de nos serveurs`);
    for (const [kind, pattern] of SECRETS) if (pattern.test(line)) problems.push(`${where} : ${kind}`);
  });
  // Clé privée répartie sur plusieurs lignes (en-tête, puis contenu à la ligne suivante).
  if (problems.length === 0 && SECRETS.some(([, pattern]) => pattern.test(text))) problems.push(`${path} : secret sur plusieurs lignes`);
  return problems;
}

describe('publication du code (#89, #132)', () => {
  it('l’export laisse de côté la CI GitLab, SonarQube, la fusion SBOM et les notes de vérification', () => {
    for (const path of ['.gitlab-ci.yml', 'sonar-project.properties', 'ci/merge-sbom.mjs', 'ci/LISEZMOI.md', 'docs/verifications/80-clavier-icone.md']) {
      assert.ok(rules.some((ignored) => ignored(path)), path);
    }
    assert.ok(!exported.some((path) => path.startsWith('docs/verifications/')));
    // Ce qui sert à un contributeur part, y compris ce garde-fou et ses règles.
    for (const path of ['README.md', 'LICENSE', '.gitattributes', 'api/test/publication.test.ts', 'doc/scripts/mots-internes.mts',
      'docs/api/openapi.yaml', 'ci/browser/smoke.mjs', 'api/test/webhook-https.test.ts']) {
      assert.ok(exported.includes(path), path);
    }
  });

  it('les motifs visent ce qu’ils doivent, et pas une clé assemblée à l’exécution', () => {
    // Valeurs factices construites ici, pour que ce fichier n'en contienne aucune en clair.
    const body = 'A'.repeat(64);
    const samples = [`glpat-${'x'.repeat(20)}`, `ghp_${'a'.repeat(36)}`, `github_pat_${'b'.repeat(30)}`, `AKIA${'C'.repeat(16)}`,
      `-----BEGIN RSA PRIVATE KEY-----\n${body}`, `'-----BEGIN PRIVATE KEY-----\\n${body}'`];
    for (const sample of samples) assert.ok(SECRETS.some(([, pattern]) => pattern.test(sample)), sample.slice(0, 16));
    const assembled = "const pem = ['-----BEGIN PRIVATE KEY-----', key.toString('base64'), '-----END PRIVATE KEY-----'].join('\\n');";
    assert.ok(!SECRETS.some(([, pattern]) => pattern.test(assembled)));
    // Mots comparés en minuscules et sans accents, en entier seulement.
    const list = new Set([digest('exemple')]);
    assert.deepEqual(forbiddenWords('Un Exémple.', list), ['exemple']);
    assert.deepEqual(forbiddenWords('exemples, contre-exemple', list), ['exemple']);
    assert.deepEqual(forbiddenWords('exemples', list), []);
    assert.deepEqual(forbiddenWords('sha512-xy+Exemple6Q4w==', list), [], 'pas dans une empreinte en base64');
    assert.equal(PEOPLE.size, 8);
    assert.equal(INTERNAL_DOMAINS.size + INTERNAL_SERVERS.size, 5);
  });

  it('aucun fichier exporté ne contient d’adresse interne, de nom de l’équipe ni de secret', () => {
    assert.ok(exported.length > 100, `${exported.length} fichiers seulement : liste incomplète ?`);
    const problems: string[] = [];
    for (const path of exported) {
      const url = new URL(path, root);
      if (!statSync(url).isFile()) continue;
      const bytes = readFileSync(url);
      if (bytes.subarray(0, 8000).includes(0)) continue; // binaire (images, polices)
      problems.push(...problemsIn(path, bytes.toString('utf8')));
    }
    assert.deepEqual(problems, []);
  });
});
