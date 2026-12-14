import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

// Modèles de mail (#33) : format convenu avec #32. Un dossier par usage avec subject.txt,
// body.txt et body.html ; layout.html commun avec {{content}} et {{subject}}.
const dir = new URL('../mails/', import.meta.url);
const read = (path: string) => readFile(new URL(path, dir), 'utf8');
const variables = (text: string) => new Set([...text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map((match) => match[1] ?? ''));

const usages: Record<string, { allowed: string[]; required: string[] }> = {
  'verify-email': { allowed: ['displayName', 'code', 'link', 'expiresIn'], required: ['code', 'link', 'expiresIn'] },
  'account-exists': { allowed: ['link'], required: ['link'] },
  'confirm-email': { allowed: ['displayName', 'link', 'expiresIn'], required: ['link', 'expiresIn'] },
  'reset-password': { allowed: ['displayName', 'code', 'link', 'expiresIn'], required: ['code', 'link', 'expiresIn'] },
  invite: { allowed: ['displayName', 'householdName', 'link', 'expiresIn'], required: ['householdName', 'link', 'expiresIn'] },
  join: {
    allowed: ['displayName', 'householdName', 'currentHouseholdName', 'link', 'expiresIn'],
    required: ['householdName', 'currentHouseholdName', 'link', 'expiresIn'],
  },
};

// Contraintes des clients mail : styles en attributs, rien de chargé depuis le web.
function assertMailSafe(html: string, name: string) {
  assert.doesNotMatch(html, /<style|<script|<link|<img|@import|url\(/i, `${name} : style, script ou ressource externe`);
  assert.doesNotMatch(html, /\bclass=/i, `${name} : classe CSS sans feuille de style`);
  const urls = [...html.matchAll(/https?:\/\/[^\s"'<]+/g)].map((match) => match[0]);
  assert.deepEqual(urls, [], `${name} : adresse en dur, utiliser {{link}}`);
}

describe('modèles de mail', () => {
  it('le gabarit commun contient le contenu et le sujet, en 600 px au plus', async () => {
    const layout = await read('layout.html');
    assert.deepEqual(variables(layout), new Set(['subject', 'content']));
    assert.match(layout, /max-width:600px/);
    assert.match(layout, /<html lang="fr">/);
    assertMailSafe(layout, 'layout.html');
  });

  for (const [usage, { allowed, required }] of Object.entries(usages)) {
    it(`${usage} : sujet d'une ligne, texte et HTML avec les seules variables prévues`, async () => {
      const subject = await read(`${usage}/subject.txt`);
      const text = await read(`${usage}/body.txt`);
      const html = await read(`${usage}/body.html`);
      assert.equal(subject.trim().split('\n').length, 1, 'sujet sur une ligne');
      assert.ok(subject.trim().length <= 80, 'sujet court');
      for (const [name, content] of [['subject.txt', subject], ['body.txt', text], ['body.html', html]] as const) {
        for (const variable of variables(content)) {
          assert.ok(allowed.includes(variable), `${usage}/${name} : variable inconnue {{${variable}}}`);
        }
      }
      for (const variable of required) {
        assert.ok(variables(text).has(variable), `${usage}/body.txt : {{${variable}}} manquant`);
        assert.ok(variables(html).has(variable), `${usage}/body.html : {{${variable}}} manquant`);
      }
      assert.doesNotMatch(text, /<[a-z]/i, 'body.txt sans HTML');
      assertMailSafe(html, `${usage}/body.html`);
    });
  }

  it('les mails français vouvoient, sans « tu »', async () => {
    const tutoiement = /\b(tu|te|toi|ton|ta|tes)\b|\bt’|\b(choisis|copie|ignore)\b|\bouvre ce\b|\b(confirme|valide) (ton|ta|tes)\b/i;
    for (const usage of Object.keys(usages)) {
      for (const name of ['subject.txt', 'body.txt', 'body.html']) {
        assert.doesNotMatch(await read(`${usage}/${name}`), tutoiement, `${usage}/${name}`);
      }
    }
  });

  it('aucun mail ne parle de « foyer » ni de « household » (hors variables {{householdName}} et {{currentHouseholdName}})', async () => {
    for (const prefix of ['', 'en/', 'de/', 'es/', 'nl/', 'pt/', 'it/', 'pl/', 'sv/', 'cs/', 'da/']) {
      const files = ['layout.html', ...Object.keys(usages).flatMap((usage) => ['subject.txt', 'body.txt', 'body.html'].map((name) => `${usage}/${name}`))];
      for (const file of files) {
        const content = (await read(`${prefix}${file}`)).replace(/\{\{(current)?householdName\}\}/gi, '');
        assert.doesNotMatch(content, /foyer|household/i, `${prefix}${file}`);
      }
    }
  });

  // Polices de l'app (Bricolage Grotesque pour le titre, Manrope pour le texte) : nommées en tête
  // de pile, sans chargement ; un client qui ne les a pas retombe sur une police sans empattement.
  it('polices de l’app partout, plus de Georgia ni de police par défaut sur les boutons', async () => {
    for (const prefix of ['', 'en/', 'de/', 'es/', 'nl/', 'pt/', 'it/', 'pl/', 'sv/', 'cs/', 'da/']) {
      const layout = await read(`${prefix}layout.html`);
      assert.doesNotMatch(layout, /Georgia|,serif;/, `${prefix}layout.html`);
      assert.match(layout, /font-family:'Bricolage Grotesque',Manrope,[^;]*sans-serif;[^"]*">Kalende</, `${prefix}layout.html : titre`);
      const families = [...layout.matchAll(/font-family:([^;]+);/g)].map((match) => match[1] ?? '');
      for (const family of families) assert.match(family, /^('Bricolage Grotesque',)?Manrope,.*sans-serif$/, `${prefix}layout.html : ${family}`);
      for (const usage of Object.keys(usages)) {
        const html = await read(`${prefix}${usage}/body.html`);
        for (const [link] of html.matchAll(/<a [^>]*display:inline-block[^>]*>/g)) {
          assert.match(link, /font-family:Manrope,[^;]*sans-serif;/, `${prefix}${usage} : bouton`);
        }
      }
    }
  });

  // Invitation d'un compte existant (#139) : l'avertissement « vous quittez votre espace » est dans le mail.
  it('join : prévient qu’on quitte son espace actuel, et qu’il peut être supprimé', async () => {
    for (const [prefix, leave, deleted] of [['', /vous quittez votre espace actuel, .*\{\{currentHouseholdName\}\}/, /supprimé avec ses données/], ['en/', /you leave your current space, .*\{\{currentHouseholdName\}\}/, /deleted with its data/]] as const) {
      for (const name of ['body.txt', 'body.html']) {
        const content = await read(`${prefix}join/${name}`);
        assert.match(content, leave, `${prefix}join/${name}`);
        assert.match(content, deleted, `${prefix}join/${name}`);
      }
    }
  });

  it('le code de validation est seul dans son bloc, pour se sélectionner d’un geste', async () => {
    const html = await read('verify-email/body.html');
    assert.match(html, /<p [^>]*user-select:all;[^>]*>\{\{code\}\}<\/p>/);
    assert.match(await read('verify-email/body.txt'), /\n\{\{code\}\}\n/);
  });
});
