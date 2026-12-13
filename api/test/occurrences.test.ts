import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setupAdmin, testApp } from './helpers.ts';

type Auth = { authorization: string };
type Occurrence = { entryId: string; direction: string; name: string; date: string; amountCents: number };

describe('GET /occurrences et revenus dans /stats/monthly', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  const ids: Record<string, string> = {};
  before(async () => {
    app = await testApp({ now: () => new Date('2027-01-10T12:00:00Z') });
    admin = await setupAdmin(app);
    const add = async (name: string, amountCents: number, schedule: object, extra: object = {}) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/commitments',
        headers: admin,
        payload: { name, billing: { amountCents, schedule }, ...extra },
      });
      ids[name] = response.json().id;
    };
    await add('Fin de mois', 3100, { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-31' });
    await add('Bissextile', 2900, { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2028-01-31' });
    await add('Annuel', 12000, { cycleUnit: 'year', cycleInterval: 1, anchorDate: '2026-03-15' });
    await add('Arrêté', 500, { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2026-12-05' }, { endDate: '2027-02-05' });
    // Revenu inséré directement en base : ce test ne dépend que du calcul des échéances.
    const { rows } = await app.db.query<{ id: string }>(
      `WITH h AS (SELECT id FROM household LIMIT 1),
            t AS (INSERT INTO income_type (name, household_id) SELECT 'Freelance', h.id FROM h RETURNING id, household_id),
            e AS (INSERT INTO recurring_entry (direction, name, currency, income_type_id, beneficiary_name, household_id)
                  SELECT 'income', 'Salaire de Maud', 'EUR', t.id, 'Maud', t.household_id FROM t RETURNING id)
       INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date)
       SELECT e.id, '2027-01-28', 250000, 'month', 1, '2027-01-28' FROM e RETURNING entry_id AS id`,
    );
    ids['Salaire de Maud'] = (rows[0] as { id: string }).id;
  });
  after(() => app.close());

  const occurrences = async (query: string) => {
    const response = await app.inject({ url: `/api/v1/occurrences?${query}`, headers: admin });
    assert.equal(response.statusCode, 200, response.body);
    return response.json() as Occurrence[];
  };
  const datesOf = (list: Occurrence[], name: string) => list.filter((o) => o.name === name).map((o) => o.date);

  it('échéance mensuelle du 31 : dernier jour de février', async () => {
    const list = await occurrences('from=2027-01-01&to=2027-04-30');
    assert.deepEqual(datesOf(list, 'Fin de mois'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('février bissextile : 29/02', async () => {
    const list = await occurrences('from=2028-01-01&to=2028-03-31');
    assert.deepEqual(datesOf(list, 'Bissextile'), ['2028-01-31', '2028-02-29', '2028-03-31']);
  });

  it('périodicité annuelle : une échéance par an', async () => {
    const list = await occurrences('from=2027-01-01&to=2028-12-31');
    assert.deepEqual(datesOf(list, 'Annuel'), ['2027-03-15', '2028-03-15']);
  });

  it('abonnement arrêté : rien après la date de fin (incluse)', async () => {
    const list = await occurrences('from=2026-12-01&to=2027-06-30');
    assert.deepEqual(datesOf(list, 'Arrêté'), ['2026-12-05', '2027-01-05', '2027-02-05']);
  });

  it('bornes incluses, tri par date puis nom, champs du contrat', async () => {
    const list = await occurrences('from=2027-01-28&to=2027-01-31');
    assert.deepEqual(list.map((o) => [o.date, o.name]), [
      ['2027-01-28', 'Salaire de Maud'],
      ['2027-01-31', 'Fin de mois'],
    ]);
    assert.deepEqual(list[0], {
      entryId: ids['Salaire de Maud'],
      direction: 'income',
      name: 'Salaire de Maud',
      date: '2027-01-28',
      amountCents: 250000,
      currency: 'EUR',
      householdAmountCents: 250000,
      categoryId: null,
      userId: null,
      beneficiaryName: 'Maud',
      professional: false,
    });
    assert.equal(list[1]?.direction, 'expense');
  });

  it('filtre direction', async () => {
    const incomes = await occurrences('from=2027-01-01&to=2027-03-31&direction=income');
    assert.ok(incomes.length === 3 && incomes.every((o) => o.direction === 'income'));
    const expenses = await occurrences('from=2027-01-01&to=2027-03-31&direction=expense');
    assert.ok(expenses.length > 0 && expenses.every((o) => o.direction === 'expense'));
  });

  it('refuse une période inversée, de plus de 731 jours, ou mal formée (422)', async () => {
    for (const query of [
      'from=2027-02-01&to=2027-01-31',
      'from=2027-01-01&to=2029-01-01', // 732 jours (2028 est bissextile)
      'from=2027-02-30&to=2027-03-01',
      'from=2027-01-01',
      'from=2027-01-01&to=2027-01-31&direction=autre',
    ]) {
      const response = await app.inject({ url: `/api/v1/occurrences?${query}`, headers: admin });
      assert.equal(response.statusCode, 422, query);
    }
    // 731 jours exactement, bornes incluses : accepté.
    assert.equal((await app.inject({ url: '/api/v1/occurrences?from=2027-01-01&to=2028-12-31', headers: admin })).statusCode, 200);
  });

  it('401 sans jeton', async () => {
    assert.equal((await app.inject('/api/v1/occurrences?from=2027-01-01&to=2027-01-31')).statusCode, 401);
  });

  it('/stats/monthly inclut les revenus, la limite ne porte que sur les dépenses', async () => {
    await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { monthlyLimitCents: 3600 } });
    const months = (await app.inject({ url: '/api/v1/stats/monthly?from=2027-01&to=2027-03', headers: admin })).json();
    assert.deepEqual(
      months.map((m: { expenseCents: number; incomeCents: number; overLimit: boolean }) => [m.expenseCents, m.incomeCents, m.overLimit]),
      [
        [3600, 250000, false],
        [3600, 250000, false],
        [15100, 250000, true],
      ],
    );
  });
});
