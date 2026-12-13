import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterOptions, frequencyOf, normalizeSearch, sortByLabel } from '../src/lib/choice.ts';

test('recherche sans casse ni accents', () => {
  assert.equal(normalizeSearch(' Électricité '), 'electricite');
  assert.ok(normalizeSearch('Prélèvement SEPA').includes(normalizeSearch('prelev')));
});

test('les périodicités simples deviennent un choix direct', () => {
  assert.equal(frequencyOf('month', 1), 'month');
  assert.equal(frequencyOf('year', 1), 'year');
  assert.equal(frequencyOf('month', 3), 'custom');
});

test('les pastilles suivent l’ordre alphabétique français, sans modifier la liste reçue', () => {
  const options = ['Transport', 'Électricité', 'eau', 'Divertissement', 'Gaz'].map((label) => ({ label }));
  assert.deepEqual(sortByLabel(options).map(({ label }) => label),
    ['Divertissement', 'eau', 'Électricité', 'Gaz', 'Transport']);
  assert.equal(options[0].label, 'Transport');
});

test('la liste des catégories se filtre sans casse ni accents, triée (#92)', () => {
  const options = ['Transport', 'Électricité', 'Streaming', 'Internet'].map((label) => ({ value: label, label }));
  assert.deepEqual(filterOptions(options, '').map(({ label }) => label),
    ['Électricité', 'Internet', 'Streaming', 'Transport']);
  assert.deepEqual(filterOptions(options, 'inter').map(({ label }) => label), ['Internet']);
  assert.deepEqual(filterOptions(options, 'ELECTRICITE').map(({ label }) => label), ['Électricité']);
  assert.deepEqual(filterOptions(options, 'zzz'), []);
});

test('une recherche vide rend toutes les options, sans modifier la liste reçue (#92)', () => {
  const options = [{ value: 'b', label: 'B' }, { value: 'a', label: 'A' }];
  assert.deepEqual(filterOptions(options, '   ').map(({ value }) => value), ['a', 'b']);
  assert.deepEqual(options.map(({ value }) => value), ['b', 'a']);
});
