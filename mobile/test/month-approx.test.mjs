import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monthApprox } from '../src/shared.ts';

function baseMonth(overrides = {}) {
  return {
    month: '2026-05',
    currency: 'EUR',
    expenseCents: 10000,
    incomeCents: 200000,
    limitCents: null,
    overLimit: false,
    approximate: false,
    rateDate: null,
    missingRates: false,
    ...overrides,
  };
}

test('monthApprox n’affiche ≈ que sur la ligne effectivement convertie', () => {
  assert.deepEqual(
    monthApprox(baseMonth({ approximate: true, expenseApproximate: true, incomeApproximate: false })),
    { expense: true, income: false, remainder: true },
  );
  assert.deepEqual(
    monthApprox(baseMonth({ approximate: true, expenseApproximate: false, incomeApproximate: true })),
    { expense: false, income: true, remainder: true },
  );
  assert.deepEqual(
    monthApprox(baseMonth({ approximate: false, expenseApproximate: false, incomeApproximate: false })),
    { expense: false, income: false, remainder: false },
  );
});

test('monthApprox se replie sur approximate si le serveur ne détaille pas par ligne', () => {
  assert.deepEqual(
    monthApprox(baseMonth({ approximate: true })),
    { expense: true, income: true, remainder: true },
  );
});
