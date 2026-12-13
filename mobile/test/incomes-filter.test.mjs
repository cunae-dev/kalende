import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beneficiaryFilters, filterIncomes, resolveIncomeFilter } from '../src/incomes-filter.ts';

const alice = { id: '1', userId: 'u1', beneficiaryName: null, name: 'Salaire Alice' };
const bob = { id: '2', userId: 'u2', beneficiaryName: null, name: 'Salaire Bob' };
const claire = { id: '3', userId: null, beneficiaryName: 'Claire', name: 'Prime Claire' };

const label = (income) => (income.userId === 'u1' ? 'Alice' : income.userId === 'u2' ? 'Bob' : income.beneficiaryName ?? '');

test('réinitialise le filtre si le bénéficiaire filtré disparaît après suppression', () => {
  const afterDeleteOnlyOneLeft = beneficiaryFilters([alice], label, 'fr');
  assert.equal(resolveIncomeFilter('user:u2', afterDeleteOnlyOneLeft), '');
  assert.deepEqual(filterIncomes([alice], resolveIncomeFilter('user:u2', afterDeleteOnlyOneLeft)), [alice]);

  const twoOthersLeft = beneficiaryFilters([alice, claire], label, 'fr');
  assert.equal(resolveIncomeFilter('user:u2', twoOthersLeft), '');
  assert.deepEqual(filterIncomes([alice, claire], resolveIncomeFilter('user:u2', twoOthersLeft)), [alice, claire]);
});

test('conserve le filtre tant que le bénéficiaire est présent parmi plusieurs choix', () => {
  const filters = beneficiaryFilters([bob, alice], label, 'fr');
  assert.equal(resolveIncomeFilter('user:u2', filters), 'user:u2');
  assert.deepEqual(filterIncomes([bob, alice], 'user:u2'), [bob]);
});

test('trie les bénéficiaires selon la langue demandée', () => {
  const entries = [
    { id: '1', userId: 'u1', beneficiaryName: null, name: 'A' },
    { id: '2', userId: 'u2', beneficiaryName: null, name: 'B' },
  ];
  const names = { u1: 'Élodie', u2: 'Fanny' };
  const fr = beneficiaryFilters(entries, (i) => names[i.userId], 'fr');
  assert.deepEqual(fr.map(([, text]) => text), ['Élodie', 'Fanny']);
});
