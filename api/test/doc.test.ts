// Doc Docusaurus (#98) : garde-fous sur les sources, sans construire le site (la construction,
// dans doc/, refuse elle-même ressources extérieures, adresses internes et liens cassés).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { INTERNAL_DOMAINS, forbiddenWords } from '../../doc/scripts/mots-internes.mts';

const root = new URL('../../', import.meta.url);
const doc = new URL('doc/', root);
const read = (url: URL) => readFileSync(url, 'utf8');
const pages = readdirSync(new URL('docs/', doc)).filter((f) => f.endsWith('.md'));
// Version anglaise (#130) : mêmes fichiers, mêmes ancres ; une page absente retombe sur le français.
const EN = 'i18n/en/docusaurus-plugin-content-docs/current/';
const enPages = readdirSync(new URL(EN, doc)).filter((f) => f.endsWith('.md'));
// Dépôt public du code (#132) : seul lien extérieur permis dans les pages.
const PUBLIC_REPO = 'https://github.com/cunae-dev/kalende';
const internal = (text: string) => /gitlab|registry\./i.test(text) || forbiddenWords(text, INTERNAL_DOMAINS).length > 0;

describe('doc Docusaurus (#98)', () => {
  it('isolée : hors des workspaces et jamais copiée dans l’image de l’application', () => {
    assert.deepEqual(JSON.parse(read(new URL('package.json', root))).workspaces, ['api', 'web']);
    assert.doesNotMatch(read(new URL('Dockerfile', root)), /\bdoc\b/);
    assert.ok(existsSync(new URL('package-lock.json', doc)), 'verrou propre à doc/');
  });

  it('les pages de la doc sont là, dans le sommaire', () => {
    // Guide d'utilisation, puis la section Auto-hébergement, puis l'API.
    const order = ['index', 'premiers-pas', 'abonnements', 'revenus', 'mois-et-calendrier', 'bilan', 'parametres', 'jetons',
      'auto-hebergement', 'installation', 'modes', 'configuration', 'mails', 'sauvegarde', 'mise-a-jour', 'commandes', 'api'];
    assert.deepEqual(pages.map((p) => p.replace(/\.md$/, '')).sort(), [...order].sort());
    const sidebar = read(new URL('sidebars.ts', doc));
    for (const page of order) assert.ok(sidebar.includes(`'${page}'`), page);
  });

  it('version anglaise : pages connues, mêmes identifiants et mêmes ancres que le français (#130)', () => {
    const front = (text: string) => text.split('---')[1]!.split('\n').filter((l) => /^(id|slug|sidebar_position):/.test(l));
    const anchors = (text: string) => [...text.matchAll(/\{#([a-z0-9-]+)\}/g)].map((m) => m[1]).sort();
    for (const page of enPages) {
      assert.ok(pages.includes(page), `${EN}${page} sans page française`);
      const fr = read(new URL(`docs/${page}`, doc));
      const en = read(new URL(`${EN}${page}`, doc));
      assert.deepEqual(front(en), front(fr), page);
      assert.deepEqual(anchors(en), anchors(fr), page);
    }
  });

  it('liens entre pages valides (fichier et ancre) ; aucun lien extérieur ni adresse interne', () => {
    const problems: string[] = [];
    const sources = [...pages.map((page) => ({ dir: 'docs/', page })), ...enPages.map((page) => ({ dir: EN, page }))];
    for (const { dir, page } of sources) {
      const text = read(new URL(`${dir}${page}`, doc));
      if (internal(text)) problems.push(`${page} : adresse interne`);
      for (const [, href] of text.matchAll(/\]\(([^)]+)\)/g)) {
        const target = href as string;
        if (target === PUBLIC_REPO) continue;
        if (/^https?:|^\/\//.test(target)) problems.push(`${page} → ${target} (extérieur)`);
        else if (target.startsWith('pathname:///')) {
          if (!existsSync(new URL(`static/${target.slice('pathname:///'.length)}`, doc))) problems.push(`${page} → ${target}`);
        } else {
          // Liens en adresse relative (./api#principes), sans .md : un fichier .md ne se résout plus
          // quand une page anglaise manque et retombe sur le français (#130).
          const [file, anchor] = target.split('#');
          if (file && !/^\.\/[a-z-]+$/.test(file)) { problems.push(`${dir}${page} → ${target} (attendu ./page)`); continue; }
          const name = file ? `${file.slice(2)}.md` : page;
          const dest = new URL(`${existsSync(new URL(`${dir}${name}`, doc)) ? dir : 'docs/'}${name}`, doc);
          if (!existsSync(dest)) problems.push(`${dir}${page} → ${target}`);
          else if (anchor && !read(dest).includes(`{#${anchor}}`)) problems.push(`${page} → ${target} (ancre)`);
        }
      }
    }
    for (const file of ['docusaurus.config.ts', 'src/css/custom.css']) {
      const text = read(new URL(file, doc));
      if (internal(text) || /fonts\.googleapis|algolia|gtag|googletagmanager/i.test(text)) problems.push(`${file} : service ou adresse interdite`);
    }
    assert.deepEqual(problems, []);
  });

  it('l’image auto-hébergée proposée porte la version courante de l’API', () => {
    const { version } = JSON.parse(read(new URL('api/package.json', root))) as { version: string };
    const env = read(new URL('deploy/selfhost/.env.example', root));
    const configuredImage = /^KALENDE_IMAGE=(.+)$/m.exec(env)?.[1];
    assert.equal(configuredImage, `ghcr.io/cunae-dev/kalende:${version}`);
  });

  it('l’accueil de la doc (fr et en) annonce la version courante, comme les commandes d’installation', () => {
    const { version } = JSON.parse(read(new URL('api/package.json', root))) as { version: string };
    for (const page of ['docs/index.md', 'i18n/en/docusaurus-plugin-content-docs/current/index.md']) {
      const text = read(new URL(page, doc));
      assert.match(text, new RegExp(`^title: "Kalende ${version.replaceAll('.', '\\.')}"$`, 'm'), page);
      assert.match(text, new RegExp(`^# Kalende ${version.replaceAll('.', '\\.')}$`, 'm'), page);
    }
  });

  it('chaque image (kalende:X.Y.Z) et chaque version du dépôt public (--branch vX.Y.Z) citées, fr et en, portent la version courante', () => {
    const { version } = JSON.parse(read(new URL('api/package.json', root))) as { version: string };
    const files = [...pages.map((f) => `docs/${f}`), ...enPages.map((f) => `${EN}${f}`)];
    const stale = files.flatMap((file) => [...read(new URL(file, doc)).matchAll(/(?:kalende:|--branch v)(\d+\.\d+\.\d+)/g)]
      .filter((m) => m[1] !== version && !/kalende:0\.4\.1/.test(m[0])).map((m) => `${file} : ${m[0]}`));
    assert.deepEqual(stale, []);
  });

  it('chaque « Kalende X.Y.Z » (fr et en) est la version courante', () => {
    const { version } = JSON.parse(read(new URL('api/package.json', root))) as { version: string };
    for (const file of [...pages.map((f) => `docs/${f}`), ...enPages.map((f) => `${EN}${f}`)]) {
      for (const m of read(new URL(file, doc)).matchAll(/Kalende (\d+\.\d+\.\d+)/g)) assert.equal(m[1], version, file);
    }
  });

  it('plus de « foyer » ni de « household » dans le texte (hors code : routes et commandes gardent leur nom)', () => {
    const files = [...pages.map((f) => `docs/${f}`), ...enPages.map((f) => `${EN}${f}`)];
    for (const file of files) {
      const prose = read(new URL(file, doc)).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
      assert.doesNotMatch(prose, /foyer|household/i, file);
    }
  });

  it('les fichiers proposés sont les copies exactes du dépôt', () => {
    assert.equal(read(new URL('static/fichiers/compose.yaml', doc)), read(new URL('deploy/selfhost/compose.yaml', root)));
    assert.equal(read(new URL('static/fichiers/env.example', doc)), read(new URL('deploy/selfhost/.env.example', root)));
    assert.equal(read(new URL('static/openapi.yaml', doc)), read(new URL('docs/api/openapi.yaml', root)));
  });
});
