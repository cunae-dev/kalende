import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setupAdmin, testApp } from './helpers.ts';

describe('GET /stats/monthly', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: { authorization: string };
  before(async () => {
    app = await testApp({ now: () => new Date('2027-02-10T12:00:00Z') });
    admin = await setupAdmin(app);
  });
  after(() => app.close());

  const stats = (query: string) => app.inject({ url: `/api/v1/stats/monthly?${query}`, headers: admin });
  const setLimit = (monthlyLimitCents: number | null) =>
    app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { monthlyLimitCents } });
  const add = (name: string, amountCents: number, schedule: object, extra: object = {}) =>
    app.inject({ method: 'POST', url: '/api/v1/commitments', headers: admin, payload: { name, billing: { amountCents, schedule }, ...extra } });

  it('total du mois, sans limite : limitCents null, overLimit faux', async () => {
    await add('Mensuel', 6000, { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-31' });
    await add('Annuel', 3999, { cycleUnit: 'year', cycleInterval: 1, anchorDate: '2026-02-15' });
    await add('Arrêté', 1000, { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2026-01-01' }, { endDate: '2027-01-31' });
    const response = await stats('from=2027-01&to=2027-03');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), [
      { month: '2027-01', currency: 'EUR', expenseCents: 7000, incomeCents: 0, limitCents: null, overLimit: false, approximate: false, expenseApproximate: false, incomeApproximate: false, rateDate: null, missingRates: false },
      { month: '2027-02', currency: 'EUR', expenseCents: 9999, incomeCents: 0, limitCents: null, overLimit: false, approximate: false, expenseApproximate: false, incomeApproximate: false, rateDate: null, missingRates: false },
      { month: '2027-03', currency: 'EUR', expenseCents: 6000, incomeCents: 0, limitCents: null, overLimit: false, approximate: false, expenseApproximate: false, incomeApproximate: false, rateDate: null, missingRates: false },
    ]);
  });

  it('dépassement strict de la limite du foyer', async () => {
    // Février 2027 : 99,99 €.
    for (const [limit, over] of [[10000, false], [9999, false], [9998, true]] as const) {
      await setLimit(limit);
      const [month] = (await stats('from=2027-02&to=2027-02')).json();
      assert.equal(month.limitCents, limit);
      assert.equal(month.overLimit, over, `limite ${limit}`);
    }
    await setLimit(null);
    assert.equal((await stats('from=2027-02&to=2027-02')).json()[0].overLimit, false);
  });

  it('refuse une période inversée, trop longue ou mal formée (422)', async () => {
    for (const query of ['from=2027-03&to=2027-01', 'from=2027-01&to=2032-01', 'from=2027-1&to=2027-02', 'from=2027-01']) {
      const response = await stats(query);
      assert.equal(response.statusCode, 422, query);
    }
    assert.equal((await stats('from=2027-01&to=2031-12')).json().length, 60);
  });
});
