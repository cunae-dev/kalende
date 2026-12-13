import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limitedExpense, monthApprox, monthRemainder, monthToRefresh } from '../src/lib/remainder.ts';

test('reste = revenus prévus moins dépenses récurrentes du mois', () => {
  assert.deepEqual(monthRemainder({ incomeCents: 210000, expenseCents: 91729 }), { cents: 118271, state: 'positive' });
});

test('charges supérieures aux revenus : reste négatif', () => {
  assert.deepEqual(monthRemainder({ incomeCents: 50000, expenseCents: 72000 }), { cents: -22000, state: 'negative' });
});

test('sans revenu ni dépense, ou à l’équilibre : zéro', () => {
  assert.deepEqual(monthRemainder({ incomeCents: 0, expenseCents: 0 }), { cents: 0, state: 'zero' });
  assert.deepEqual(monthRemainder({ incomeCents: 1500, expenseCents: 1500 }), { cents: 0, state: 'zero' });
});

test('limite : le total sans l’option, le perso seul avec (#105)', () => {
  assert.equal(limitedExpense({ expenseCents: 30000 }), 30000);
  const byScope = { personal: { expenseCents: 18000, incomeCents: 0 }, professional: { expenseCents: 12000, incomeCents: 0 } };
  assert.equal(limitedExpense({ expenseCents: 30000, byScope }), 18000);
});

test('le reste après charges reste calculé sur le total, pro compris', () => {
  assert.equal(monthRemainder({ incomeCents: 50000, expenseCents: 30000 }).cents, 20000);
});

test('« ≈ » par ligne : seules les dépenses converties portent le signe (#137, constat 2)', () => {
  const month = { approximate: true, expenseApproximate: true, incomeApproximate: false };
  assert.deepEqual(monthApprox(month), { expense: true, income: false, remainder: true });
  assert.deepEqual(monthApprox({ approximate: true, expenseApproximate: false, incomeApproximate: true }),
    { expense: false, income: true, remainder: true });
  assert.deepEqual(monthApprox({ approximate: false, expenseApproximate: false, incomeApproximate: false }),
    { expense: false, income: false, remainder: false });
});

test('« ≈ » par ligne : serveur sans le détail, le drapeau global vaut pour toutes les lignes', () => {
  assert.deepEqual(monthApprox({ approximate: true }), { expense: true, income: true, remainder: true });
  assert.deepEqual(monthApprox({ approximate: false }), { expense: false, income: false, remainder: false });
});

test('autre mois affiché : relu quand le mois courant est rechargé (#137, constat 1)', () => {
  assert.equal(monthToRefresh('2027-01', '2026-12'), '2027-01');
  assert.equal(monthToRefresh(null, '2026-12'), null);
  // Le mois choisi est devenu le mois courant (changement de jour) : rien à relire à part.
  assert.equal(monthToRefresh('2026-12', '2026-12'), null);
});
