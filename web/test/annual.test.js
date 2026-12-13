import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnnualLoader, visibleAnnualStats } from '../src/lib/annual.ts';
import { setLocale, t } from '../src/lib/i18n/index.ts';

/** @param {number} year @param {number} expenseCents @param {number} incomeCents */
function sampleStats(year, expenseCents, incomeCents) {
  return {
    year,
    computedOn: `${year}-06-15`,
    currency: 'EUR',
    expenseCents,
    incomeCents,
    byCategory: expenseCents > 0 ? [{ categoryId: 'cat-1', expenseCents }] : [],
    byMonth: [{ month: `${year}-01`, expenseCents, incomeCents }],
    previousYear: { year: year - 1, expenseCents: 0, incomeCents: 0 },
    approximate: false,
    expenseApproximate: false,
    incomeApproximate: false,
    rateDate: null,
    missingRates: false,
  };
}

test('visibleAnnualStats (#144) : n’affiche jamais les chiffres d’une autre année ou d’un autre filtre', () => {
  const result = { year: 2026, scope: /** @type {const} */ ('all'), stats: sampleStats(2026, 12000, 120000) };
  assert.equal(visibleAnnualStats(result, 2026, 'all')?.incomeCents, 120000);
  assert.equal(visibleAnnualStats(result, 2026, 'professional'), null);
  assert.equal(visibleAnnualStats(result, 2026, 'personal'), null);
  assert.equal(visibleAnnualStats(result, 2025, 'all'), null);
  assert.equal(visibleAnnualStats(null, 2026, 'all'), null);
});

test('Tout → Pro en échec réseau puis réessai réussi à 0 € (#144)', async () => {
  setLocale('fr');
  /** @type {import('../src/lib/annual.ts').AnnualState} */
  let state = { result: null, names: new Map(), loading: true, error: '' };
  const loader = createAnnualLoader((next) => { state = next; }, () => t('annual.loadFailed'));

  let rejectPro = () => {};
  let proAttempt = 0;
  let referenceReads = 0;
  const api = {
    /** @param {number} year @param {'personal' | 'professional'} [scope] */
    annual: async (year, scope) => {
      if (scope === 'professional') {
        proAttempt++;
        if (proAttempt === 1) {
          return new Promise((_resolve, reject) => {
            rejectPro = () => reject(new Error('panne réseau'));
          });
        }
        return sampleStats(year, 0, 0);
      }
      return sampleStats(year, 12000, 120000);
    },
    references: async () => {
      referenceReads++;
      return [{ id: 'cat-1', name: 'Logement' }];
    },
  };

  // 1. Chargement initial sous Tout : 1 200 € de revenus perso et 120 € de dépenses.
  await loader.load(api, 2026, 'all');
  assert.equal(state.loading, false);
  assert.equal(state.error, '');
  assert.equal(visibleAnnualStats(state.result, 2026, 'all')?.incomeCents, 120000);
  assert.equal(state.names.get('cat-1'), 'Logement');

  // 2. Passage vers Pro avec requête en attente : les anciens chiffres disparaissent aussitôt.
  const proPending = loader.load(api, 2026, 'professional');
  assert.equal(state.loading, true);
  assert.equal(state.error, '');
  assert.equal(visibleAnnualStats(state.result, 2026, 'professional'), null);
  assert.equal(state.result, null);

  // 3. Échec réseau sous Pro : message d'erreur visible, aucun ancien chiffre ni graphique sous Pro.
  rejectPro();
  await proPending;
  assert.equal(state.loading, false);
  assert.equal(state.error, 'Impossible de charger le bilan de cette année.');
  assert.equal(state.result, null);
  assert.equal(visibleAnnualStats(state.result, 2026, 'professional'), null);

  // 4. Réessai réussi sous Pro : affiche 0 € sans relire les catégories.
  await loader.load(api, 2026, 'professional');
  assert.equal(state.loading, false);
  assert.equal(state.error, '');
  const proStats = visibleAnnualStats(state.result, 2026, 'professional');
  assert.equal(proStats?.expenseCents, 0);
  assert.equal(proStats?.incomeCents, 0);
  assert.deepEqual(proStats?.byCategory, []);
  assert.equal(referenceReads, 1);

  // Vérification du repli traduit en anglais après échec.
  setLocale('en');
  proAttempt = 0;
  const failedEn = loader.load(api, 2026, 'professional');
  rejectPro();
  await failedEn;
  assert.equal(state.error, 'The overview for this year couldn’t be loaded.');
  setLocale('fr');
});

test('changement entre deux années avec réponses inversées (#144) : seule l’année sélectionnée s’affiche', async () => {
  setLocale('fr');
  /** @type {import('../src/lib/annual.ts').AnnualState} */
  let state = { result: null, names: new Map(), loading: true, error: '' };
  const loader = createAnnualLoader((next) => { state = next; }, () => t('annual.loadFailed'));

  /** @type {Record<number, { resolve: (value: ReturnType<typeof sampleStats>) => void, reject: (cause: Error) => void }>} */
  const pending = {};
  const api = {
    /** @param {number} year */
    annual: (year) => new Promise((resolve, reject) => {
      pending[year] = { resolve, reject };
    }),
    references: async () => [],
  };

  // L'utilisateur demande 2026 (lent), puis passe immédiatement sur 2025 (rapide).
  const load2026 = loader.load(api, 2026, 'all');
  const load2025 = loader.load(api, 2025, 'all');

  // 2025 répond en premier : les résultats de 2025 s'affichent.
  pending[2025].resolve(sampleStats(2025, 5000, 80000));
  await load2025;
  assert.equal(state.loading, false);
  assert.equal(state.error, '');
  assert.equal(visibleAnnualStats(state.result, 2025, 'all')?.year, 2025);
  assert.equal(visibleAnnualStats(state.result, 2025, 'all')?.incomeCents, 80000);

  // 2026 répond ensuite tardivement : ignoré, 2025 reste affiché.
  pending[2026].resolve(sampleStats(2026, 99999, 999999));
  await load2026;
  assert.equal(state.loading, false);
  assert.equal(state.error, '');
  assert.equal(visibleAnnualStats(state.result, 2025, 'all')?.year, 2025);
  assert.equal(visibleAnnualStats(state.result, 2025, 'all')?.incomeCents, 80000);
  assert.equal(visibleAnnualStats(state.result, 2026, 'all'), null);

  // Une requête ancienne (2024) qui échoue tardivement ne doit pas écraser l'année courante (2025).
  const load2024 = loader.load(api, 2024, 'all');
  const next2025 = loader.load(api, 2025, 'all');
  pending[2025].resolve(sampleStats(2025, 6000, 90000));
  await next2025;
  pending[2024].reject(new Error('réponse tardive en erreur'));
  await load2024;
  assert.equal(state.error, '');
  assert.equal(visibleAnnualStats(state.result, 2025, 'all')?.incomeCents, 90000);
});

test('premier échec puis réessai (#144) : relit les noms de catégories si le premier essai a échoué', async () => {
  /** @type {import('../src/lib/annual.ts').AnnualState} */
  let state = { result: null, names: new Map(), loading: true, error: '' };
  const loader = createAnnualLoader((next) => { state = next; }, () => 'erreur');
  let fail = true;
  let refReads = 0;
  const api = {
    /** @param {number} year */
    annual: async (year) => {
      if (fail) throw new Error('panne');
      return sampleStats(year, 1000, 2000);
    },
    references: async () => {
      refReads++;
      if (fail) throw new Error('panne');
      return [{ id: 'cat-1', name: 'Abonnements' }];
    },
  };

  await loader.load(api, 2026, 'all');
  assert.equal(state.result, null);
  assert.equal(refReads, 1);

  fail = false;
  await loader.load(api, 2026, 'all');
  assert.equal(refReads, 2);
  assert.equal(state.names.get('cat-1'), 'Abonnements');
  assert.equal(visibleAnnualStats(state.result, 2026, 'all')?.expenseCents, 1000);
});
