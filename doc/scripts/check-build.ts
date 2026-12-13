// Contrôle de la doc construite (#98), lancé par « npm run build » : la construction échoue si
// une page charge une ressource extérieure, lie un autre site, cite une adresse interne, ou si une
// adresse de la doc 0.5 (installation.html…) ou un fichier proposé manque.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { INTERNAL_DOMAINS, forbiddenWords } from './mots-internes.mts';

const build = new URL('../build/', import.meta.url).pathname;
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path);
  }
};
walk(build);

// Dépôt public du code (#132), seul lien extérieur permis dans les pages.
const PUBLIC_REPO = 'https://github.com/cunae-dev/kalende';

const problems: string[] = [];
const OLD_PAGES = ['index', 'installation', 'modes', 'configuration', 'mails', 'sauvegarde', 'mise-a-jour', 'commandes', 'api'];
for (const page of OLD_PAGES) {
  if (!files.includes(join(build, `${page}.html`))) problems.push(`adresse de la doc 0.5 absente : ${page}.html`);
}
// Version anglaise (#130) : chaque page de la doc existe aussi sous /en/, traduite ou retombée sur le français.
const PAGES = [...OLD_PAGES, 'jetons'];
for (const page of PAGES) {
  if (!files.includes(join(build, 'en', `${page}.html`))) problems.push(`page anglaise absente : en/${page}.html`);
}
for (const file of ['openapi.yaml', 'fichiers/compose.yaml', 'fichiers/env.example']) {
  if (!files.includes(join(build, file))) problems.push(`fichier proposé absent : ${file}`);
}
for (const file of files.filter((f) => /\.(html|css|js|json|xml|txt)$/.test(f))) {
  const text = readFileSync(file, 'utf8');
  const where = relative(build, file);
  if (/gitlab|registry\./i.test(text) || forbiddenWords(text, INTERNAL_DOMAINS).length > 0) problems.push(`${where} : adresse interne`);
  if (file.endsWith('.html')) {
    // Exceptions : les balises canonical et alternate de Docusaurus, vers la doc elle-même, et le dépôt
    // public du code (#132).
    for (const [, attr, url] of text.matchAll(/\b(src|href|action|srcset)="((?:https?:)?\/\/[^"]*)"/g)) {
      if (attr === 'href' && ((url as string).startsWith('https://doc.kalende.fr/') || url === PUBLIC_REPO)) continue;
      problems.push(`${where} : ${attr} extérieur (${url})`);
    }
  }
  if (file.endsWith('.css') && /url\(\s*["']?(https?:|\/\/)/i.test(text)) problems.push(`${where} : CSS extérieur`);
  if (file.endsWith('.js') && /\b(fetch|importScripts)\(\s*["'`]https?:/.test(text)) problems.push(`${where} : appel extérieur`);
}
if (problems.length > 0) {
  console.error(`Doc refusée (${problems.length}) :\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Doc contrôlée : ${files.length} fichiers, aucune ressource extérieure ni adresse interne, adresses de la 0.5 et pages anglaises présentes.`);
