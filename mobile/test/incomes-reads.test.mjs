import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi } from '../../web/src/lib/api.ts';
import { createIncomesReader, overviewStartDates, readOverviewEntries, withIncome } from '../src/incomes-reads.ts';

const salary = { id: 'i1', name: 'Salaire', userId: 'u1', schedule: { anchorDate: '2024-03-01' } };
const bonus = { id: 'i2', name: 'Prime', userId: 'u1', schedule: { anchorDate: '2025-06-01' } };
const rent = { id: 'c1', schedule: { anchorDate: '2025-01-05' } };

/** Vrai client d'API sur un faux réseau : compte chaque requête, `fail` simule une coupure. */
function network() {
  const calls = [];
  const net = {
    calls,
    fail: new Set(),
    body: {
      '/incomes': [salary], '/users': [{ id: 'u1' }], '/references/income-types': [{ id: 't1' }],
      '/currencies': { householdCurrency: 'EUR', currencies: [] }, '/household': { id: 'h1' }, '/commitments': [rent],
    },
    gate: null,
    count: (path) => calls.filter((call) => call === `GET ${path}`).length,
  };
  net.api = createApi({
    token: 'tok',
    fetcher: async (url, init = {}) => {
      const path = String(url).replace(/^.*\/v1/, '');
      calls.push(`${init.method ?? 'GET'} ${path}`);
      const body = net.body[path];
      if (net.gate) await net.gate;
      if (net.fail.has(path)) throw new TypeError('Network request failed');
      return globalThis.Response.json(body);
    },
  });
  return net;
}

function screen() {
  const state = { incomes: [], references: null, error: null, loading: true };
  const reader = createIncomesReader({
    onStart: () => { state.error = null; },
    onIncomes: (incomes) => { state.incomes = incomes; },
    onReferences: (references) => { state.references = references; },
    onError: (cause) => { state.error = cause; },
    onEnd: () => { state.loading = false; },
  });
  return { state, reader };
}

/** Comme App : la vue du foyer reprend la lecture de l'écran et ne rejette jamais. */
function overviewOf(net) {
  const overview = { startDates: [], error: null };
  overview.reload = async (incomes) => {
    try {
      const [, commitments, list] = await readOverviewEntries(net.api, incomes);
      overview.startDates = overviewStartDates(commitments, list, overview.startDates);
    } catch (cause) {
      overview.error = cause;
    }
  };
  return overview;
}

async function opened() {
  const net = network();
  const { state, reader } = screen();
  const overview = overviewOf(net);
  await overview.reload();
  await reader.open(net.api);
  net.calls.length = 0;
  return { net, state, reader, overview };
}

test('après un enregistrement : une lecture des revenus, aucune relecture des listes', async () => {
  const { net, state, reader, overview } = await opened();
  net.body['/incomes'] = [salary, bonus];
  await reader.afterChange(net.api, overview.reload);
  assert.deepEqual(net.calls.toSorted(), ['GET /commitments', 'GET /household', 'GET /incomes']);
  assert.deepEqual(state.incomes, [salary, bonus]);
  assert.equal(state.references.types.length, 1);
  assert.deepEqual(overview.startDates, ['2025-01-05', '2024-03-01', '2025-06-01']);
});

test('actualisation : une lecture de chaque ressource', async () => {
  const { net, reader, overview } = await opened();
  await reader.refresh(net.api, overview.reload);
  assert.equal(net.calls.length, 6);
  assert.equal(new Set(net.calls).size, 6);
});

test('ouverture de l’écran : la vue du foyer n’est pas relue', async () => {
  const net = network();
  const { state, reader } = screen();
  await reader.open(net.api);
  assert.equal(net.count('/incomes'), 1);
  assert.equal(net.count('/household'), 0);
  assert.equal(state.loading, false);
});

test('sans lecture partagée, la vue du foyer lit elle-même les revenus', async () => {
  const net = network();
  await readOverviewEntries(net.api);
  assert.equal(net.count('/incomes'), 1);
});

test('relecture en échec : erreur visible, données et dates gardées, rien n’est rejeté, puis nouvelle tentative', async () => {
  const { net, state, reader, overview } = await opened();
  net.fail.add('/incomes');
  await reader.afterChange(net.api, overview.reload);
  assert.equal(net.count('/incomes'), 1);
  assert.ok(state.error);
  assert.deepEqual(state.incomes, [salary]);
  assert.equal(overview.error, null);
  assert.deepEqual(overview.startDates, ['2025-01-05', '2024-03-01']);

  net.fail.clear();
  net.calls.length = 0;
  net.body['/incomes'] = [salary, bonus];
  await reader.refresh(net.api, overview.reload);
  assert.equal(net.count('/incomes'), 1);
  assert.equal(state.error, null);
  assert.deepEqual(state.incomes, [salary, bonus]);
  assert.ok(overview.startDates.includes('2025-06-01'));
});

test('coupure totale : les deux erreurs restent chacune à leur place', async () => {
  const { net, state, reader, overview } = await opened();
  for (const path of Object.keys(net.body)) net.fail.add(path);
  await reader.afterChange(net.api, overview.reload);
  assert.ok(state.error);
  assert.ok(overview.error);
});

test('listes jamais lues : un enregistrement les relit', async () => {
  const net = network();
  const { state, reader } = screen();
  const overview = overviewOf(net);
  net.fail.add('/references/income-types');
  await reader.open(net.api);
  assert.ok(state.error);
  net.fail.clear();
  await reader.afterChange(net.api, overview.reload);
  assert.equal(net.count('/references/income-types'), 2);
  assert.equal(state.references.types.length, 1);
});

test('une actualisation remplacée ne remet pas l’ancienne liste et ses listes sont relues', async () => {
  const { net, state, reader, overview } = await opened();
  const gate = Promise.withResolvers();
  net.gate = gate.promise;
  const slow = reader.refresh(net.api, overview.reload);
  net.gate = null;
  net.body['/incomes'] = [bonus];
  await reader.afterChange(net.api, overview.reload);
  gate.resolve();
  await slow;
  assert.deepEqual(state.incomes, [bonus]);
  assert.equal(net.count('/users'), 2);
});

test('écran fermé ou session terminée : une réponse tardive n’est pas affichée', async () => {
  const { net, state, reader } = await opened();
  const gate = Promise.withResolvers();
  net.gate = gate.promise;
  net.body['/incomes'] = [bonus];
  // App ignore la relecture d'une session terminée : la lecture partagée ne doit pas rester sans suite.
  const late = reader.afterChange(net.api, async () => {});
  reader.close();
  net.fail.add('/incomes');
  gate.resolve();
  await late;
  assert.deepEqual(state.incomes, [salary]);
  assert.equal(state.error, null);
});

test('la réponse du serveur remplace le revenu modifié ou ajoute le nouveau', () => {
  const edited = { ...salary, name: 'Salaire net' };
  assert.deepEqual(withIncome([salary, bonus], edited), [edited, bonus]);
  assert.deepEqual(withIncome([salary], bonus), [salary, bonus]);
});
