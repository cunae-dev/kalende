// Devise par abonnement et revenu, totaux convertis dans la devise du foyer (#82).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { saveRates } from '../src/rates.ts';
import { setupAdmin, testApp, type Auth } from './helpers.ts';

const monthly = (anchorDate: string) => ({ cycleUnit: 'month', cycleInterval: 1, anchorDate });

describe('devises (#82)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let incomeTypeId: string;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app); // foyer en EUR
    await saveRates(app.db, [
      { quote: 'USD', rateE8: 110_000_000, rateDate: '2026-11-29' },
      { quote: 'GBP', rateE8: 80_000_000, rateDate: '2026-11-28' },
    ]);
    incomeTypeId = (await app.inject({ url: '/api/v1/references/income-types', headers: admin })).json()[0].id;
  });
  after(() => app.close());

  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: admin, payload });

  it('liste des devises : celle du foyer et celles qui ont un taux', async () => {
    const response = await app.inject({ url: '/api/v1/currencies', headers: admin });
    assert.deepEqual(response.json(), {
      householdCurrency: 'EUR',
      currencies: [
        { code: 'EUR', rateDate: null },
        { code: 'GBP', rateDate: '2026-11-28' },
        { code: 'USD', rateDate: '2026-11-29' },
      ],
    });
  });

  it('abonnement en dollars, revenu en livres ; défaut : devise du foyer', async () => {
    const usd = await post('/api/v1/commitments', { name: 'Logiciel US', currency: 'USD', billing: { amountCents: 1100, schedule: monthly('2027-01-10') } });
    assert.equal(usd.statusCode, 201, usd.body);
    assert.equal(usd.json().currency, 'USD');
    const eur = await post('/api/v1/commitments', { name: 'Loyer', billing: { amountCents: 50_000, schedule: monthly('2027-01-05') } });
    assert.equal(eur.json().currency, 'EUR');
    const gbp = await post('/api/v1/incomes', { name: 'Pige', currency: 'GBP', incomeTypeId, beneficiaryName: 'Lou', billing: { amountCents: 8000, schedule: monthly('2027-01-20') } });
    assert.equal(gbp.statusCode, 201, gbp.body);
    assert.equal(gbp.json().currency, 'GBP');
  });

  it('totaux du mois convertis au dernier taux, signalés approximatifs', async () => {
    const [january] = (await app.inject({ url: '/api/v1/stats/monthly?from=2027-01&to=2027-01', headers: admin })).json();
    assert.equal(january.currency, 'EUR');
    assert.equal(january.expenseCents, 50_000 + 1000); // 11 $ = 10 €
    assert.equal(january.incomeCents, 10_000); // 80 £ = 100 €
    assert.equal(january.approximate, true);
    // « ≈ » par total (#88) : dépenses (dollars) et revenus (livres) sont tous deux convertis ici.
    assert.deepEqual([january.expenseApproximate, january.incomeApproximate], [true, true]);
    assert.equal(january.rateDate, '2026-11-28');
    assert.equal(january.missingRates, false);
  });

  it('échéances : montant d’origine et montant dans la devise du foyer', async () => {
    const list = (await app.inject({ url: '/api/v1/occurrences?from=2027-01-01&to=2027-01-31', headers: admin })).json();
    const us = list.find((o: { name: string }) => o.name === 'Logiciel US');
    assert.deepEqual({ amountCents: us.amountCents, currency: us.currency, householdAmountCents: us.householdAmountCents }, { amountCents: 1100, currency: 'USD', householdAmountCents: 1000 });
    const rent = list.find((o: { name: string }) => o.name === 'Loyer');
    assert.equal(rent.householdAmountCents, 50_000);
  });

  it('devise sans taux ou sans centimes : refusée', async () => {
    const chf = await post('/api/v1/commitments', { name: 'Suisse', currency: 'CHF', billing: { amountCents: 100, schedule: monthly('2027-01-01') } });
    assert.equal(chf.statusCode, 422);
    assert.equal(chf.json().code, 'no_exchange_rate');
    assert.deepEqual(chf.json().errors.map((e: { field: string; code: string }) => [e.field, e.code]), [['currency', 'no_exchange_rate']]);
    const jpy = await post('/api/v1/commitments', { name: 'Japon', currency: 'JPY', billing: { amountCents: 100, schedule: monthly('2027-01-01') } });
    assert.equal(jpy.json().code, 'unsupported_currency');
  });

  it('changer la devise d’un abonnement', async () => {
    const id = (await app.inject({ url: '/api/v1/commitments', headers: admin })).json().find((c: { name: string }) => c.name === 'Loyer').id;
    const patched = await app.inject({ method: 'PATCH', url: `/api/v1/commitments/${id}`, headers: admin, payload: { currency: 'USD' } });
    assert.equal(patched.json().currency, 'USD');
    const refused = await app.inject({ method: 'PATCH', url: `/api/v1/commitments/${id}`, headers: admin, payload: { currency: 'CHF' } });
    assert.equal(refused.statusCode, 422);
  });

  it('sans aucun taux : seule la devise du foyer', async () => {
    const other = await testApp();
    try {
      const auth = await setupAdmin(other, 'b@exemple.test');
      assert.deepEqual((await other.inject({ url: '/api/v1/currencies', headers: auth })).json().currencies, [{ code: 'EUR', rateDate: null }]);
      const usd = await other.inject({ method: 'POST', url: '/api/v1/commitments', headers: auth, payload: { name: 'X', currency: 'USD', billing: { amountCents: 1, schedule: monthly('2027-01-01') } } });
      assert.equal(usd.json().code, 'no_exchange_rate');
    } finally {
      await other.close();
    }
  });

  it('« ≈ » par total : un seul total converti, un seul signalé (#88)', async () => {
    const other = await testApp();
    try {
      const auth = await setupAdmin(other, 'seul@exemple.test');
      await saveRates(other.db, [{ quote: 'USD', rateE8: 110_000_000, rateDate: '2026-11-29' }]);
      const typeId = (await other.inject({ url: '/api/v1/references/income-types', headers: auth })).json()[0].id;
      await other.inject({ method: 'POST', url: '/api/v1/commitments', headers: auth, payload: { name: 'US', currency: 'USD', billing: { amountCents: 1100, schedule: monthly('2027-01-10') } } });
      await other.inject({ method: 'POST', url: '/api/v1/incomes', headers: auth, payload: { name: 'Salaire', incomeTypeId: typeId, beneficiaryName: 'Lou', billing: { amountCents: 100, schedule: monthly('2027-01-20') } } });
      const [month] = (await other.inject({ url: '/api/v1/stats/monthly?from=2027-01&to=2027-01', headers: auth })).json();
      assert.deepEqual([month.approximate, month.expenseApproximate, month.incomeApproximate], [true, true, false]);
    } finally {
      await other.close();
    }
  });
});
