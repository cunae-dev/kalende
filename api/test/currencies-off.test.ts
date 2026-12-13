import assert from 'node:assert/strict';
import { it } from 'node:test';
import { saveRates } from '../src/rates.ts';
import { setupAdmin, testApp } from './helpers.ts';

it('mode off : garde les conversions des données existantes et limite les nouvelles devises', async () => {
  const app = await testApp({ ratesEnabled: false });
  try {
    const headers = await setupAdmin(app);
    await saveRates(app.db, [{ quote: 'USD', rateE8: 110_000_000, rateDate: '2026-11-29' }]);
    const { rows: [household] } = await app.db.query('SELECT id FROM household');
    const { rows: [entry] } = await app.db.query(
      "INSERT INTO recurring_entry (direction, name, currency, household_id) VALUES ('expense', 'Historique', 'USD', $1) RETURNING id",
      [household.id],
    );
    await app.db.query(
      "INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date) VALUES ($1, '2027-01-01', 1100, 'month', 1, '2027-01-01')",
      [entry.id],
    );
    const currencies = await app.inject({ url: '/api/v1/currencies', headers });
    assert.deepEqual(currencies.json().currencies, [{ code: 'EUR', rateDate: null }]);
    const billing = { amountCents: 100, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-02' } };
    const refused = await app.inject({ method: 'POST', url: '/api/v1/commitments', headers, payload: { name: 'Nouveau', currency: 'USD', billing } });
    assert.deepEqual([refused.statusCode, refused.json().code], [422, 'no_exchange_rate']);
    const unchanged = await app.inject({ method: 'PATCH', url: `/api/v1/commitments/${entry.id}`, headers, payload: { name: 'Renommé', currency: 'USD' } });
    assert.equal(unchanged.statusCode, 200, unchanged.body);
    const [existing] = (await app.inject({ url: '/api/v1/occurrences?from=2027-01-01&to=2027-01-01', headers })).json();
    assert.equal(existing.householdAmountCents, 1000);
  } finally {
    await app.close();
  }
});
