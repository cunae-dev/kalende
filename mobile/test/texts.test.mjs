import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { locales, setLocale } from '../src/shared.ts';
import { m, mFor } from '../src/texts.ts';

test('m() suit la langue active et remplace les paramètres connus', () => {
  try {
    setLocale('fr', null);
    assert.equal(m('field.value', { label: 'Date', value: '01/12' }), 'Date : 01/12');
    assert.equal(m('field.today'), 'Aujourd’hui');
    assert.equal(m('settings.server', { server: 'app.kalende.fr' }), 'Serveur : app.kalende.fr');
    assert.match(m('server.defaultSummary'), /app\.kalende\.fr/);
    assert.equal(m('server.selfHosted'), 'Utiliser un serveur auto-hébergé');
    assert.match(m('server.certHint'), /réglages de sécurité/);
    assert.match(m('server.unreachableSelfHosted'), /certificat auto-signé/);

    setLocale('en', null);
    assert.equal(m('field.value', { label: 'Date', value: '12/01' }), 'Date: 12/01');
    assert.equal(m('field.today'), 'Today');
    assert.equal(m('settings.version', { version: '0.5.1' }), 'Kalende mobile 0.5.1');
    assert.equal(m('settings.server', {}), 'Server: {server}');
    assert.match(m('server.defaultSummary'), /app\.kalende\.fr/);
    assert.equal(m('server.selfHosted'), 'Use a self-hosted server');
    assert.match(m('server.certHint'), /security settings/);
    assert.match(m('server.unreachableSelfHosted'), /self-signed certificate/);
  } finally {
    setLocale('fr', null);
  }
});

test('les textes français propres au mobile vouvoient', () => {
  setLocale('fr', null);
  const checked = [
    'onboarding.defaults.text',
    'onboarding.reopenHelp',
    'danger.purgeBackupWeb',
    'server.defaultSummary',
    'server.certHint',
    'server.unreachableSelfHosted',
    'localNotif.intro',
    'localNotif.denied',
    'localNotif.monthlyHelp',
    'localNotif.monthlyBody',
    'reset.tokenPlaceholder',
    'reset.done',
  ];
  for (const key of checked) {
    const text = m(key, { month: 'décembre' });
    assert.doesNotMatch(text, /\b(tu|ton|ta|tes|toi|te)\b/i, `${key} ne doit pas tutoyer : ${text}`);
  }
  assert.match(m('reset.done'), /Vous pouvez maintenant vous connecter/);
  assert.match(m('localNotif.monthlyBody', { month: 'décembre' }), /Vérifiez vos abonnements/);
});

test('aucun texte du mobile ne contient « foyer » ni « household »', () => {
  const keys = Object.keys(catalog('fr'));
  assert.ok(keys.length >= 70, `attendu au moins 70 clés mobile, trouvé ${keys.length}`);
  for (const key of keys) {
    const frText = mFor('fr', key);
    const enText = mFor('en', key);
    assert.doesNotMatch(frText, /\bfoyers?\b/i, `${key} (fr) ne doit pas contenir « foyer » : ${frText}`);
    assert.doesNotMatch(enText, /\bhouseholds?\b/i, `${key} (en) ne doit pas contenir « household » : ${enText}`);
  }
  assert.match(mFor('fr', 'settings.webOnly'), /membres de l’espace/);
  assert.equal(mFor('fr', 'onboarding.defaults.title'), 'Données de départ');
  assert.match(mFor('en', 'settings.webOnly'), /space members/);
  assert.equal(mFor('en', 'onboarding.defaults.title'), 'Starter data');
});

function catalog(lang) {
  return JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), 'utf8'));
}

test('les catalogues ont les mêmes clés et paramètres et suivent la langue demandée', () => {
  const source = catalog('fr');
  const params = text => (text.match(/\{\w+\}/g) ?? []).sort();
  const languages = ['fr', 'en', 'de', 'es', 'it', 'nl', 'pt', 'pl', 'sv', 'cs', 'da'];
  for (const lang of new Set([...languages, ...locales])) {
    const messages = catalog(lang);
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(source).sort(), lang);
    for (const [key, text] of Object.entries(messages)) {
      assert.ok(text.trim(), key);
      assert.deepEqual(params(text), params(source[key]), lang + ' ' + key);
      assert.equal(mFor(lang, key), text);
    }
  }
});
