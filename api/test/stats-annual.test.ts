// #15 : totaux annuels, détail par mois et par catégorie, comparaison avec l'année précédente.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { saveRates } from '../src/rates.ts';
import { setupAdmin, testApp, type Auth } from './helpers.ts';

const monthly = (anchorDate: string) => ({ cycleUnit: 'month', cycleInterval: 1, anchorDate });

describe('GET /stats/annual (#15)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let categories: { id: string; name: string }[];
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    categories = (await app.inject({ url: '/api/v1/references/categories', headers: admin })).json();
    const category = (name: string) => categories.find((c) => c.name === name)?.id;
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: admin, payload });
    // 10 € par mois depuis novembre 2026, 12 € à partir de juillet 2027.
    const video = (await post('/api/v1/commitments', { name: 'Vidéo', categoryId: category('Streaming'), billing: { amountCents: 1000, schedule: monthly('2026-11-15') } })).json().id;
    await post(`/api/v1/entries/${video}/revisions`, { effectiveFrom: '2027-07-01', amountCents: 1200 });
    // 120 € par an, en mars.
    await post('/api/v1/commitments', { name: 'Assurance', categoryId: category('Assurance'), billing: { amountCents: 12_000, schedule: { cycleUnit: 'year', cycleInterval: 1, anchorDate: '2027-03-01' } } });
    // Sans catégorie, arrêté fin avril 2027.
    await post('/api/v1/commitments', { name: 'Essai', endDate: '2027-04-30', billing: { amountCents: 500, schedule: monthly('2027-01-10') } });
    const typeId = (await app.inject({ url: '/api/v1/references/income-types', headers: admin })).json()[0].id;
    await post('/api/v1/incomes', { name: 'Salaire', incomeTypeId: typeId, beneficiaryName: 'Lou', billing: { amountCents: 200_000, schedule: monthly('2027-01-28') } });
  });
  after(() => app.close());

  const annual = (year: string, headers: Auth = admin) => app.inject({ url: `/api/v1/stats/annual?year=${year}`, headers });

  it('le total annuel égale la somme des échéances de l’année (12 mois de /stats/monthly)', async () => {
    const year = (await annual('2027')).json();
    const months = (await app.inject({ url: '/api/v1/stats/monthly?from=2027-01&to=2027-12', headers: admin })).json();
    const sum = (key: 'expenseCents' | 'incomeCents') => months.reduce((total: number, m: Record<string, number>) => total + (m[key] as number), 0);
    assert.equal(year.expenseCents, 1000 * 6 + 1200 * 6 + 12_000 + 500 * 4);
    assert.equal(year.expenseCents, sum('expenseCents'));
    assert.equal(year.incomeCents, 200_000 * 12);
    assert.equal(year.incomeCents, sum('incomeCents'));
    assert.deepEqual(
      year.byMonth.map((m: { month: string; expenseCents: number }) => [m.month, m.expenseCents]),
      months.map((m: { month: string; expenseCents: number }) => [m.month, m.expenseCents]),
    );
    assert.equal(year.year, 2027);
    assert.equal(year.currency, 'EUR');
    assert.match(year.computedOn, /^\d{4}-\d{2}-\d{2}$/);
  });

  it('par catégorie : plus grosses dépenses d’abord, null pour « sans catégorie »', async () => {
    const { byCategory } = (await annual('2027')).json();
    const name = (id: string | null) => (id === null ? null : categories.find((c) => c.id === id)?.name);
    assert.deepEqual(
      byCategory.map((c: { categoryId: string | null; expenseCents: number }) => [name(c.categoryId), c.expenseCents]),
      [['Streaming', 13_200], ['Assurance', 12_000], [null, 2000]],
    );
  });

  it('évolution : comparaison avec l’année précédente', async () => {
    const { previousYear } = (await annual('2027')).json();
    assert.deepEqual(previousYear, { year: 2026, expenseCents: 2000, incomeCents: 0 });
    const empty = (await annual('2020')).json();
    assert.deepEqual([empty.expenseCents, empty.byCategory, empty.byMonth.length], [0, [], 12]);
  });

  it('année invalide : 422, code de champ', async () => {
    const cases: [string, string][] = [['27', 'pattern'], ['1969', 'out_of_range'], ['2201', 'out_of_range'], ['deux', 'pattern']];
    for (const [year, code] of cases) {
      const response = await annual(year);
      assert.equal(response.statusCode, 422, year);
      assert.equal(response.json().errors[0].code, code, year);
    }
    assert.equal((await app.inject({ url: '/api/v1/stats/annual' , headers: admin })).statusCode, 422);
  });

  it('foyer de la session seulement ; 401 sans session', async () => {
    const other = await setupAdmin(app, 'autre@exemple.test', 'Autre');
    const year = (await annual('2027', other)).json();
    assert.deepEqual([year.expenseCents, year.incomeCents, year.byCategory], [0, 0, []]);
    assert.equal((await app.inject({ url: '/api/v1/stats/annual?year=2027' })).statusCode, 401);
  });
});

describe('périmètre du bilan annuel (#131)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let personalCategory: string;
  let professionalCategory: string;

  const inject = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url: `/api/v1${url}`, headers: admin, ...(payload ? { payload } : {}) });
  const annual = (scope?: string) =>
    inject('GET', `/stats/annual?year=2027${scope === undefined ? '' : `&scope=${scope}`}`);
  const yearly = (amountCents: number, anchorDate: string) => ({
    amountCents, schedule: { cycleUnit: 'year', cycleInterval: 1, anchorDate },
  });
  const amounts = (expenseCents: number, incomeCents: number) => ({ expenseCents, incomeCents });
  const zero = amounts(0, 0);

  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    assert.equal((await inject('PATCH', '/household', { proEnabled: true })).statusCode, 200);
    await saveRates(app.db, [
      { quote: 'GBP', rateE8: 80_000_000, rateDate: '2026-11-25' },
      { quote: 'USD', rateE8: 125_000_000, rateDate: '2026-11-29' },
      { quote: 'CHF', rateE8: 100_000_000, rateDate: '2026-11-20' },
    ]);
    const categories = (await inject('GET', '/references/categories')).json() as { id: string }[];
    personalCategory = categories[0]!.id;
    professionalCategory = categories[1]!.id;
    const incomeTypeId = (await inject('GET', '/references/income-types')).json()[0].id;
    const entries = [
      ['/commitments', { name: 'Perso', categoryId: personalCategory, billing: yearly(1000, '2026-02-01') }],
      ['/commitments', { name: 'Pro', professional: true, categoryId: professionalCategory, currency: 'USD', billing: yearly(2500, '2026-03-01') }],
      ['/commitments', { name: 'Pro sans taux', professional: true, currency: 'CHF', billing: yearly(4000, '2027-01-01') }],
      ['/incomes', { name: 'Revenu perso', incomeTypeId, beneficiaryName: 'A', currency: 'GBP', billing: yearly(2400, '2026-06-01') }],
      ['/incomes', { name: 'Revenu pro', professional: true, incomeTypeId, beneficiaryName: 'B', billing: yearly(7000, '2027-09-01') }],
    ] as const;
    for (const [url, body] of entries) {
      const response = await inject('POST', url, body);
      assert.equal(response.statusCode, 201, response.body);
    }
    await app.db.query("DELETE FROM exchange_rate WHERE quote = 'CHF'");
  });
  after(() => app.close());

  it('applique le filtre aux totaux, catégories, douze mois, année précédente et indicateurs de change', async () => {
    for (const [scope, expected] of Object.entries({
      personal: {
        ...amounts(1000, 3000), categoryId: () => personalCategory, months: { 2: amounts(1000, 0), 6: amounts(0, 3000) },
        previous: amounts(1000, 3000), byScope: { personal: amounts(1000, 3000), professional: zero },
        fx: [true, false, true, '2026-11-25', false],
      },
      professional: {
        ...amounts(2000, 7000), categoryId: () => professionalCategory, months: { 3: amounts(2000, 0), 9: amounts(0, 7000) },
        previous: amounts(2000, 0), byScope: { personal: zero, professional: amounts(2000, 7000) },
        fx: [true, true, false, '2026-11-29', true],
      },
    })) {
      const response = await annual(scope);
      assert.equal(response.statusCode, 200, response.body);
      const year = response.json();
      assert.deepEqual(amounts(year.expenseCents, year.incomeCents), amounts(expected.expenseCents, expected.incomeCents));
      assert.deepEqual(year.byCategory, [{ categoryId: expected.categoryId(), expenseCents: expected.expenseCents }]);
      const months: Partial<Record<number, typeof zero>> = expected.months;
      assert.deepEqual(year.byMonth, Array.from({ length: 12 }, (_, i) => ({
        month: `2027-${String(i + 1).padStart(2, '0')}`, ...(months[i + 1] ?? zero),
      })));
      assert.deepEqual(year.previousYear, { year: 2026, ...expected.previous });
      assert.deepEqual(year.byScope, expected.byScope);
      assert.deepEqual([year.approximate, year.expenseApproximate, year.incomeApproximate, year.rateDate, year.missingRates], expected.fx);
    }
  });

  it('sans filtre, garde le total du foyer et la ventilation existante', async () => {
    const year = (await annual()).json();
    assert.deepEqual(amounts(year.expenseCents, year.incomeCents), amounts(3000, 10_000));
    assert.deepEqual(year.previousYear, { year: 2026, ...amounts(3000, 3000) });
    assert.deepEqual(year.byScope, { personal: amounts(1000, 3000), professional: amounts(2000, 7000) });
    assert.equal(year.byCategory.length, 2);
    assert.equal(year.missingRates, true);
  });

  it('refuse une valeur inconnue et un filtre quand l’option est désactivée', async () => {
    const invalid = await annual('all');
    assert.equal(invalid.statusCode, 422);
    assert.equal(invalid.json().errors[0].field, 'scope');
    assert.equal(invalid.json().errors[0].code, 'enum');

    assert.equal((await inject('PATCH', '/household', { proEnabled: false })).statusCode, 200);
    for (const scope of ['personal', 'professional']) {
      const response = await annual(scope);
      assert.equal(response.statusCode, 422);
      assert.equal(response.json().code, 'validation_failed');
      assert.equal(response.json().errors[0].field, 'scope');
      assert.equal(response.json().errors[0].code, 'scope_disabled');
    }
    const year = (await annual()).json();
    assert.deepEqual(amounts(year.expenseCents, year.incomeCents), amounts(3000, 10_000));
    assert.equal(year.byScope, undefined);
  });
});
