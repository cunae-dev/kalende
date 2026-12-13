// Préparation de la traduction (#83) : chaque erreur de champ a un code stable, que le web traduit.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setupAdmin, testApp, type Auth } from './helpers.ts';

describe('codes des erreurs de champ (#83)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
  });
  after(() => app.close());

  const errors = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const response = await app.inject({ method, url, headers: admin, ...(payload ? { payload } : {}) });
    assert.equal(response.statusCode, 422, response.body);
    return response.json().errors as { field: string; code: string; message: string; params?: object }[];
  };
  const schedule = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-15' };

  it('schéma : mot-clé comme code, borne en paramètre, aucune valeur envoyée', async () => {
    const long = 'x'.repeat(101);
    const found = await errors('POST', '/api/v1/commitments', { name: long, billing: { amountCents: -1, schedule } });
    assert.deepEqual(
      found.map(({ field, code, params }) => ({ field, code, params })),
      [
        { field: 'name', code: 'maxLength', params: { limit: 100 } },
        { field: 'billing.amountCents', code: 'minimum', params: { limit: 0 } },
      ],
    );
    assert.ok(!JSON.stringify(found).includes(long));
    const missing = await errors('POST', '/api/v1/commitments', { billing: { amountCents: 1, schedule } });
    assert.deepEqual(missing.map(({ field, code }) => ({ field, code })), [{ field: 'name', code: 'required' }]);
    const date = await errors('GET', '/api/v1/occurrences?from=hier&to=2027-01-01');
    assert.deepEqual(date.map(({ field, code, params }) => ({ field, code, params })), [{ field: 'from', code: 'format', params: { format: 'date' } }]);
  });

  it('règles de l’API : codes précis', async () => {
    const pick = (list: { field: string; code: string; params?: object }[]) => list.map(({ field, code, params }) => ({ field, code, ...(params ? { params } : {}) }));
    assert.deepEqual(pick(await errors('GET', '/api/v1/occurrences?from=2027-02-01&to=2027-01-01')), [{ field: 'to', code: 'before_from' }]);
    assert.deepEqual(pick(await errors('GET', '/api/v1/occurrences?from=2027-01-01&to=2030-01-01')), [
      { field: 'to', code: 'range_too_long', params: { limit: 731, unit: 'day' } },
    ]);
    assert.deepEqual(pick(await errors('GET', '/api/v1/stats/monthly?from=2027-01&to=2032-01')), [
      { field: 'to', code: 'range_too_long', params: { limit: 60, unit: 'month' } },
    ]);
    assert.deepEqual(
      pick(await errors('POST', '/api/v1/commitments', { name: 'A', categoryId: '00000000-0000-4000-8000-000000000000', billing: { amountCents: 1, schedule } })),
      [{ field: 'categoryId', code: 'unknown_reference' }],
    );
    const currency = await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { currency: 'JPY' } });
    assert.deepEqual(pick(currency.json().errors), [{ field: 'currency', code: 'unsupported_currency' }]);
    const timezone = await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { timezone: 'Mars/Olympus' } });
    assert.deepEqual(pick(timezone.json().errors), [{ field: 'timezone', code: 'unknown_timezone' }]);
  });

  it('le message français reste présent', async () => {
    const [error] = await errors('GET', '/api/v1/occurrences?from=2027-02-01&to=2027-01-01');
    assert.equal(error?.message, 'antérieure à from');
  });
});
