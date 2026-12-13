import assert from 'node:assert/strict';
import { test } from 'node:test';
import { householdDate, inputMoney, parseCents } from '../src/lib/format.ts';

test('convertit les montants en centimes sans arrondir la saisie', () => {
  assert.equal(parseCents(' 19,99 '), 1999);
  assert.equal(parseCents('0.29'), 29);
  assert.equal(parseCents('0'), 0);
  assert.equal(parseCents('10000000000,00'), 1_000_000_000_000);

  for (const invalid of ['', '0,001', '-1', '1e3', '10000000000,01']) {
    assert.equal(parseCents(invalid), null);
  }

  assert.equal(inputMoney(0), '0,00');
  assert.equal(inputMoney(null), '');
});

test('démarre le mois dans le fuseau du foyer plutôt qu’en UTC', () => {
  const instant = new Date('2027-01-31T23:30:00Z');
  assert.equal(householdDate('Europe/Paris', instant), '2027-02-01');
  assert.equal(householdDate('UTC', instant), '2027-01-31');
});

test('abrège les graduations d’axe : 6 k€ plutôt que 6 000,00 €', async () => {
  const { axisMoney } = await import('../src/lib/format.ts');
  const text = axisMoney(600_000, 'EUR').replace(/\s/g, ' ');
  assert.match(text, /^6 k ?€$|^€6K$/);
  assert.doesNotMatch(axisMoney(250_000, 'EUR'), /,00/);
});
