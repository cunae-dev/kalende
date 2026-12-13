// Génère THIRD_PARTY_NOTICES.md (licence AGPL-3.0-only, #3) : composants tiers livrés avec Kalende,
// avec leur licence et son texte. À relancer après un changement de dépendances :
//   node api/scripts/third-party-notices.ts
// Un test (api/test/notices.test.ts) échoue si un paquet de production manque.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

interface LockEntry {
  version?: string;
  license?: string;
  dev?: boolean;
  devOptional?: boolean;
  link?: boolean;
}
const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, LockEntry> };

/** Paquets du web compilés dans le JavaScript envoyé au navigateur (le reste du web ne sert qu'au build). */
export const WEB_RUNTIME = ['svelte', '@sveltejs/kit', 'devalue', 'esm-env', 'clsx'];

/** Paquets installés dans l'image (dépendances de production de l'API). */
export function productionPackages(): [string, LockEntry][] {
  return Object.entries(lock.packages)
    .filter(([path, entry]) => path.startsWith('node_modules/') && !entry.dev && !entry.devOptional && !entry.link)
    .map(([path, entry]): [string, LockEntry] => [path.slice('node_modules/'.length).replace(/\/node_modules\//g, ' › '), entry])
    .sort(([a], [b]) => a.localeCompare(b, 'en'));
}

function licenseText(name: string): string | null {
  const dir = `node_modules/${name.replace(/ › /g, '/node_modules/')}/`;
  let files: string[];
  try {
    files = readdirSync(new URL(dir, root));
  } catch {
    return null;
  }
  const file = files.find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  return file ? read(dir + file).trim() : null;
}

function block(title: string, version: string | undefined, license: string | undefined, text: string | null): string {
  const body = text ?? '(le paquet ne fournit pas de texte de licence ; licence déclarée ci-dessus)';
  return `### ${title}${version ? ` ${version}` : ''}\n\nLicence : ${license ?? 'non déclarée'}\n\n\`\`\`\n${body}\n\`\`\`\n`;
}

const web = WEB_RUNTIME.map((name) => {
  const entry = lock.packages[`node_modules/${name}`] ?? {};
  return block(name, entry.version, entry.license, licenseText(name));
});
const api = productionPackages().map(([name, entry]) => block(name, entry.version, entry.license, licenseText(name)));

const output = `# Composants tiers

Kalende est sous licence AGPL-3.0-only (fichier LICENSE). Les composants ci-dessous gardent leur
propre licence. Fichier généré par \`node api/scripts/third-party-notices.ts\` ; ne pas modifier à la main.

## Police de caractères

Manrope (web/src/lib/fonts), SIL Open Font License 1.1 :

\`\`\`
${read('web/src/lib/fonts/OFL.txt').trim()}
\`\`\`

Bricolage Grotesque (web/src/lib/fonts, nom et grands titres), SIL Open Font License 1.1 :

\`\`\`
${read('web/src/lib/fonts/OFL-bricolage-grotesque.txt').trim()}
\`\`\`

## Logos et icônes

- Logos des fournisseurs intégrés au web : Simple Icons, CC0 1.0. Détail : web/src/lib/providers/NOTICE.
- Liste de la bibliothèque d'icônes : dashboard-icons, Apache-2.0. Détail : api/assets/NOTICE.
- Les noms et logos de marques restent la propriété de leurs titulaires.

## Bibliothèques compilées dans l'application web (${web.length})

${web.join('\n')}
## Bibliothèques du serveur, installées dans l'image (${api.length})

${api.join('\n')}
## Hors de Kalende

L'image Docker repose sur node:26-alpine (Node.js et Alpine Linux) : ce sont des programmes
distincts, livrés avec leurs propres licences dans l'image de base.
`;
writeFileSync(new URL('THIRD_PARTY_NOTICES.md', root), output);
console.log(`THIRD_PARTY_NOTICES.md : ${web.length} paquets web, ${api.length} paquets serveur`);
