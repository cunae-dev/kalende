import assert from 'node:assert/strict';
import { test } from 'node:test';
import { incomeReader } from '../src/lib/income-reading.ts';

/** Lectures des revenus au résultat choisi ; `home` garde celles reçues par l'accueil. */
function setup() {
  /** @type {{ reads: number, down: boolean, home: Promise<unknown>[] }} */
  const state = { reads: 0, down: false, home: [] };
  const read = incomeReader(
    { incomes: () => { state.reads++; return state.down ? Promise.reject(new Error('panne')) : Promise.resolve([]); } },
    async (reading) => { state.home.push(reading); await reading.catch(() => undefined); },
  );
  return { state, read };
}

test('ouverture et réessai d’une ouverture : l’accueil n’est pas relu', async () => {
  const { state, read } = setup();
  state.down = true;
  await assert.rejects(read({ saved: false }).reading);
  state.down = false;
  await read({ saved: false }).reading;
  assert.equal(state.reads, 2);
  assert.equal(state.home.length, 0);
});

test('relecture en échec après un enregistrement : le réessai rafraîchit aussi l’accueil, en une lecture', async () => {
  const { state, read } = setup();
  state.down = true;
  await assert.rejects(read({ saved: true }).reading);
  // Toujours en panne : l'accueil reste à rafraîchir au réessai suivant.
  await assert.rejects(read({ saved: false }).reading);
  state.down = false;
  state.reads = 0;
  const retry = read({ saved: false });
  await Promise.all([retry.reading, retry.home]);
  assert.equal(state.reads, 1);
  assert.equal(state.home.length, 3);
  assert.equal(state.home.at(-1), retry.reading);

  // L'accueil est à jour : une ouverture suivante ne le relit plus.
  await read({ saved: false }).reading;
  assert.equal(state.home.length, 3);
});
