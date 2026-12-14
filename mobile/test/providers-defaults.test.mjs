import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULTS as API_DEFAULTS } from '../../api/src/defaults.ts';
import { defaultReferences, missingDefaultReferences } from '../src/default-references.ts';
import {
  categoryAfterSuggestion, detectProvider, extractCode, initialOf, logos, suggestedCategoryId,
} from '../src/shared.ts';

test('détection de fournisseur et suggestion de catégorie fonctionnent via shared.ts', () => {
  const match = detectProvider('Netflix Standard');
  assert.ok(match);
  assert.equal(match.provider.name, 'Netflix');
  assert.ok(match.provider.logo && typeof logos[match.provider.logo] === 'string');

  const categories = [
    { id: 'c1', name: 'Logement' },
    { id: 'c2', name: 'Streaming' },
  ];
  assert.equal(suggestedCategoryId(match, categories), 'c2');
  assert.equal(categoryAfterSuggestion('', false, 'c2'), 'c2');
  assert.equal(categoryAfterSuggestion('c1', true, 'c2'), 'c1');
  assert.equal(initialOf('  Électricité '), 'É');
  assert.equal(initialOf('   '), '?');
});

test('extractCode garde uniquement les 6 premiers chiffres', () => {
  assert.equal(extractCode('Code : 482 913'), '482913');
  assert.equal(extractCode('12-34-56-78'), '123456');
  assert.equal(extractCode('abc'), '');
});

test('defaultReferences et missingDefaultReferences évitent les doublons sans casse ni accents', () => {
  const frIncomes = defaultReferences('income-types', 'fr');
  const enIncomes = defaultReferences('income-types', 'en');
  assert.ok(frIncomes.includes('Salaire'));
  assert.ok(enIncomes.includes('Salary'));

  const frCategories = defaultReferences('categories', 'fr');
  assert.ok(frCategories.includes('Électricité'));

  const missing = missingDefaultReferences(
    [{ name: 'electricite' }, { name: 'LOYER' }],
    ['Électricité', 'Loyer', 'Internet'],
  );
  assert.deepEqual(missing, ['Internet']);
});

test('defaultReferences mobile reste strictement aligné avec api/src/defaults.ts pour toutes les langues du serveur', () => {
  for (const lang of Object.keys(API_DEFAULTS)) {
    assert.deepEqual([...defaultReferences('categories', lang)], [...API_DEFAULTS[lang].category]);
    assert.deepEqual([...defaultReferences('income-types', lang)], [...API_DEFAULTS[lang].income_type]);
    assert.deepEqual([...defaultReferences('payment-methods', lang)], [...API_DEFAULTS[lang].payment_method]);
  }
});
