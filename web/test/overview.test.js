import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOverview } from '../src/lib/overview.ts';

/** Seule la date de départ compte ici.
 * @param {string} anchorDate @returns {any} */
const entry = (anchorDate) => ({ schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate } });
const account = { admin: true, demo: false, skipped: false };

/** @param {Record<string, (...args: unknown[]) => unknown>} overrides */
function fakeApi(overrides = {}) {
  /** @type {string[]} */
  const calls = [];
  /** @param {string} name @param {unknown} value @returns {any} */
  const answer = (name, value) => async (/** @type {unknown[]} */ ...args) => {
    calls.push([name, ...args].join(' '));
    const override = overrides[name];
    return override ? override(...args) : value;
  };
  return {
    calls,
    client: {
      household: answer('household', { name: 'Exemple', timezone: 'Europe/Paris', currency: 'EUR', monthlyLimitCents: 1000 }),
      commitments: answer('commitments', [entry('2026-01-05')]),
      incomes: answer('incomes', [entry('2025-12-01')]),
      month: answer('month', []),
      references: answer('references', []),
    },
  };
}

test('ouverture : chaque ressource est lue une seule fois', async () => {
  const { client, calls } = fakeApi();
  const { overview, onboarding } = await readOverview(client, account);
  assert.deepEqual(calls.map((call) => call.split(' ')[0]).sort(), ['commitments', 'household', 'incomes', 'month']);
  assert.deepEqual(overview.startDates, ['2026-01-05', '2025-12-01']);
  assert.equal(overview.month.limitCents, 1000);
  assert.equal(onboarding, false);
});

test('après un revenu modifié : la lecture de la liste est partagée, pas refaite', async () => {
  const { client, calls } = fakeApi();
  const { overview } = await readOverview(client, account, Promise.resolve([entry('2024-03-01')]));
  assert.ok(!calls.includes('incomes'));
  assert.deepEqual(overview.startDates, ['2026-01-05', '2024-03-01']);
});

test('échec de la lecture partagée ou de l’espace : l’accueil le signale', async () => {
  await assert.rejects(readOverview(fakeApi().client, account, Promise.reject(new Error('revenus'))), /revenus/);
  const { client } = fakeApi({ household: () => Promise.reject(new Error('espace')) });
  await assert.rejects(readOverview(client, account), /espace/);
});

test('le mois et les moyens de paiement partent en parallèle', async () => {
  let release = () => {};
  const month = new Promise((resolve) => { release = () => resolve([]); });
  const { client, calls } = fakeApi({ commitments: () => [], month: () => month });
  const reading = readOverview(client, account);
  await new Promise((resolve) => { globalThis.setTimeout(resolve, 5); });
  // Le mois n'a pas encore répondu : les moyens de paiement sont déjà demandés.
  assert.ok(calls.includes('references payment-methods'));
  release();
  assert.equal((await reading).onboarding, true);
});

test('moyens de paiement illisibles : pas d’accueil de nouvel espace, mais pas d’erreur', async () => {
  const { client } = fakeApi({ commitments: () => [], references: () => Promise.reject(new Error('panne')) });
  assert.equal((await readOverview(client, account)).onboarding, false);
});
