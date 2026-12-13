import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approxMoney } from '../src/lib/format.ts';

test('un montant converti porte « ≈ », un montant exact non (#82)', () => {
  assert.equal(approxMoney(1234, 'EUR', false), new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(12.34));
  assert.ok(approxMoney(1234, 'EUR', true).startsWith('≈ '));
});
