import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectLocale, intlLocale, setLocale, t } from '../src/lib/i18n/index.ts';
import { fieldMessage } from '../src/lib/field-errors.ts';
import { dateLabel, formatMoney, inputMoney, scheduleLabel } from '../src/lib/format.ts';

/** @param {Record<string, string>} values */
const store = (values = {}) => ({ getItem: (/** @type {string} */ key) => values[key] ?? null, setItem() {} });

test('langue de départ : choix de l’appareil, sinon navigateur, sinon anglais', () => {
  assert.equal(detectLocale(store({ 'kalende.locale': 'en' }), ['fr-FR']), 'en');
  assert.equal(detectLocale(store(), ['en-US', 'fr']), 'en');
  assert.equal(detectLocale(store(), ['de-AT', 'fr-CH']), 'de');
  assert.equal(detectLocale(store(), ['pt-BR']), 'pt');
  assert.equal(detectLocale(store(), ['pl-PL']), 'pl');
  assert.equal(detectLocale(store(), ['sv-FI', 'en']), 'sv');
  assert.equal(detectLocale(store(), ['cs']), 'cs');
  assert.equal(detectLocale(store(), ['da-DK']), 'da');
  assert.equal(detectLocale(store(), ['ja-JP', 'fr-CH']), 'fr');
  assert.equal(detectLocale(store(), ['ja-JP']), 'en');
  assert.equal(detectLocale(store({ 'kalende.locale': 'xx' }), []), 'fr');
});

test('erreurs de champ traduites par leur code (!71)', () => {
  const issue = { field: 'name', code: 'maxLength', message: 'must NOT have more than 100 characters', params: { limit: 100 } };
  assert.equal(fieldMessage(issue), '100 caractères au plus.');
  // Code inconnu ou borne absente : le texte français du serveur en français.
  assert.equal(fieldMessage({ field: 'x', code: 'inconnu', message: 'texte du serveur' }), 'texte du serveur');
  assert.equal(fieldMessage({ field: 'x', code: 'maxLength', message: 'sans borne' }), 'sans borne');
  setLocale('en', null);
  try {
    assert.equal(fieldMessage(issue), '100 characters at most.');
    assert.equal(fieldMessage({ field: 'to', code: 'before_from', message: 'antérieure à from' }), 'The end must come after the start.');
    // En anglais, jamais le texte français du serveur.
    assert.equal(fieldMessage({ field: 'x', code: 'inconnu', message: 'texte du serveur' }), 'Invalid value.');
  } finally {
    setLocale('fr', null);
  }
});

test('dates, montants et périodicités suivent la langue', () => {
  assert.equal(intlLocale('en'), 'en-GB');
  assert.equal(scheduleLabel({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2026-01-01' }), 'Par mois');
  assert.equal(scheduleLabel({ cycleUnit: 'week', cycleInterval: 2, anchorDate: '2026-01-01' }), 'Toutes les 2 semaines');
  setLocale('en', null);
  try {
    assert.equal(scheduleLabel({ cycleUnit: 'year', cycleInterval: 3, anchorDate: '2026-01-01' }), 'Every 3 years');
    assert.equal(dateLabel('2026-11-29'), '29 Nov 2026');
    assert.equal(formatMoney(123456, 'EUR'), '€1,234.56');
    assert.equal(t('nav.accueil'), 'Home');
    setLocale('de', null);
    assert.equal(scheduleLabel({ cycleUnit: 'week', cycleInterval: 2, anchorDate: '2026-01-01' }), 'Alle 2 Wochen');
    assert.equal(formatMoney(123456, 'EUR'), '1.234,56\u00a0€');
    assert.equal(inputMoney(1250), '12,50');
    // Tchèque : formes sans accord au nombre, Intl.PluralRules distingue few/many.
    setLocale('cs', null);
    assert.equal(scheduleLabel({ cycleUnit: 'week', cycleInterval: 3, anchorDate: '2026-01-01' }), 'Každý 3. týden');
    setLocale('da', null);
    assert.equal(scheduleLabel({ cycleUnit: 'month', cycleInterval: 2, anchorDate: '2026-01-01' }), 'Hver 2. måned');
  } finally {
    setLocale('fr', null);
  }
});
