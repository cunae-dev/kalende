import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, PASSWORD, setupAdmin, testApp, type Auth } from './helpers.ts';

// #31 : deux foyers sur la même instance ; B ne lit, ne modifie ni ne supprime rien de A.
// Les nouvelles routes sont ajoutées aux scénarios d'isolation applicables.
const monthly = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-15' };

describe('isolation entre foyers', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let a: Auth;
  let b: Auth;
  const A: Record<string, string> = {};
  let bCommitment: string;
  let bIncome: string;
  let bIncomeType: string;
  let iconFetches = 0;

  const req = (headers: Auth, method: string, url: string, payload?: object) =>
    app.inject({ method: method as 'GET', url, headers, ...(payload ? { payload } : {}) });
  const ok = async (headers: Auth, method: string, url: string, payload?: object) => {
    const response = await req(headers, method, url, payload);
    assert.ok(response.statusCode < 300, `${method} ${url} : ${response.statusCode} ${response.body}`);
    return response.json();
  };

  before(async () => {
    app = await testApp({
      now: () => new Date('2027-02-10T12:00:00Z'),
      iconLibrary: 'https://icons.exemple.test/png/',
      iconFetch: async () => {
        iconFetches += 1;
        return new Response(null, { status: 404 });
      },
    });
    a = await setupAdmin(app, 'a@exemple.test', 'Foyer A');
    const aMember = await createUser(app, 'membre-a', a);
    A.user = (await ok(aMember, 'GET', '/api/v1/auth/me')).id;
    A.token = (await ok(a, 'POST', '/api/v1/auth/tokens', { name: 'Jeton A', scope: 'read' })).id;
    A.category = (await ok(a, 'POST', '/api/v1/references/categories', { name: 'Abos A' })).id;
    A.paymentMethod = (await ok(a, 'POST', '/api/v1/references/payment-methods', { name: 'Carte de A' })).id;
    A.incomeType = (await ok(a, 'POST', '/api/v1/references/income-types', { name: 'Freelance' })).id;
    const commitment = await ok(a, 'POST', '/api/v1/commitments', {
      name: 'Vidéo A',
      categoryId: A.category,
      paymentMethodId: A.paymentMethod,
      billing: { amountCents: 1000, schedule: monthly },
    });
    A.commitment = commitment.id;
    A.revision = (await ok(a, 'POST', `/api/v1/entries/${A.commitment}/revisions`, { effectiveFrom: '2027-03-01', amountCents: 1200 })).id;
    A.income = (
      await ok(a, 'POST', '/api/v1/incomes', { name: 'Salaire A', userId: A.user, incomeTypeId: A.incomeType, billing: { amountCents: 200000, schedule: monthly } })
    ).id;
    A.incomeRevision = (await ok(a, 'GET', `/api/v1/incomes/${A.income}`)).revisions[0].id;
    await ok(a, 'PATCH', '/api/v1/household', { monthlyLimitCents: 500 });

    b = await setupAdmin(app, 'b@exemple.test', 'Foyer B');
    bIncomeType = (await ok(b, 'POST', '/api/v1/references/income-types', { name: 'Freelance' })).id;
    bCommitment = (await ok(b, 'POST', '/api/v1/commitments', { name: 'Vidéo B', billing: { amountCents: 700, schedule: monthly } })).id;
    bIncome = (
      await ok(b, 'POST', '/api/v1/incomes', { name: 'Salaire B', beneficiaryName: 'Lou', incomeTypeId: bIncomeType, billing: { amountCents: 1000, schedule: monthly } })
    ).id;
  });
  after(() => app.close());

  it('chemin : chaque route qui prend un identifiant de A répond 404 à B', async () => {
    const revisionBody = { effectiveFrom: '2027-01-15', amountCents: 1, schedule: monthly };
    const cases: [string, string, object?][] = [
      ['GET', `/api/v1/commitments/${A.commitment}`],
      ['PUT', `/api/v1/commitments/${A.commitment}/icon/library`, { name: 'netflix' }],
      ['DELETE', `/api/v1/auth/tokens/${A.token}`],
      ['PATCH', `/api/v1/commitments/${A.commitment}`, { name: 'piraté' }],
      ['DELETE', `/api/v1/commitments/${A.commitment}`],
      ['GET', `/api/v1/incomes/${A.income}`],
      ['PATCH', `/api/v1/incomes/${A.income}`, { name: 'piraté' }],
      ['DELETE', `/api/v1/incomes/${A.income}`],
      ['POST', `/api/v1/entries/${A.commitment}/revisions`, { effectiveFrom: '2027-06-01', amountCents: 1 }],
      ['POST', `/api/v1/entries/${A.income}/revisions`, { effectiveFrom: '2027-06-01', amountCents: 1 }],
      ['PUT', `/api/v1/entries/${A.commitment}/revisions/${A.revision}`, { effectiveFrom: '2027-03-01', amountCents: 1 }],
      ['PUT', `/api/v1/entries/${A.income}/revisions/${A.incomeRevision}`, revisionBody],
      ['DELETE', `/api/v1/entries/${A.commitment}/revisions/${A.revision}`],
      // Révision de A sous un engagement de B.
      ['PUT', `/api/v1/entries/${bCommitment}/revisions/${A.revision}`, { effectiveFrom: '2027-03-01', amountCents: 1 }],
      ['DELETE', `/api/v1/entries/${bCommitment}/revisions/${A.revision}`],
      ['PATCH', `/api/v1/references/categories/${A.category}`, { name: 'piraté' }],
      ['DELETE', `/api/v1/references/categories/${A.category}`],
      ['PATCH', `/api/v1/references/payment-methods/${A.paymentMethod}`, { name: 'piraté' }],
      ['DELETE', `/api/v1/references/payment-methods/${A.paymentMethod}`],
      ['PATCH', `/api/v1/references/income-types/${A.incomeType}`, { name: 'piraté' }],
      ['DELETE', `/api/v1/references/income-types/${A.incomeType}`],
      ['PATCH', `/api/v1/users/${A.user}`, { disabled: true }],
    ];
    for (const [method, url, payload] of cases) {
      const response = await req(b, method, url, payload);
      assert.equal(response.statusCode, 404, `${method} ${url} : ${response.body}`);
      assert.equal(response.json().code, 'not_found');
    }
    assert.equal(iconFetches, 0);
  });

  it('corps : une référence de A dans une écriture de B répond 422 sur le champ', async () => {
    const cases: [string, string, object, string][] = [
      ['POST', '/api/v1/commitments', { name: 'X', categoryId: A.category, billing: { amountCents: 1, schedule: monthly } }, 'categoryId'],
      ['POST', '/api/v1/commitments', { name: 'X', paymentMethodId: A.paymentMethod, billing: { amountCents: 1, schedule: monthly } }, 'paymentMethodId'],
      ['PATCH', `/api/v1/commitments/${bCommitment}`, { categoryId: A.category }, 'categoryId'],
      ['PATCH', `/api/v1/commitments/${bCommitment}`, { paymentMethodId: A.paymentMethod }, 'paymentMethodId'],
      ['POST', '/api/v1/incomes', { name: 'X', userId: A.user, incomeTypeId: bIncomeType, billing: { amountCents: 1, schedule: monthly } }, 'userId'],
      ['POST', '/api/v1/incomes', { name: 'X', beneficiaryName: 'Lou', incomeTypeId: A.incomeType, billing: { amountCents: 1, schedule: monthly } }, 'incomeTypeId'],
      ['PATCH', `/api/v1/incomes/${bIncome}`, { userId: A.user }, 'userId'],
      ['PATCH', `/api/v1/incomes/${bIncome}`, { incomeTypeId: A.incomeType }, 'incomeTypeId'],
    ];
    for (const [method, url, payload, field] of cases) {
      const response = await req(b, method, url, payload);
      assert.equal(response.statusCode, 422, `${method} ${url} ${field}`);
      assert.deepEqual(response.json().errors.map((e: { field: string }) => e.field), [field]);
    }
  });

  it('listes, calendrier et totaux : B ne voit rien de A', async () => {
    const commitments = await ok(b, 'GET', '/api/v1/commitments');
    assert.deepEqual(commitments.map((c: { name: string }) => c.name), ['Vidéo B']);
    assert.deepEqual((await ok(b, 'GET', '/api/v1/incomes')).map((i: { name: string }) => i.name), ['Salaire B']);
    for (const kind of ['categories', 'payment-methods']) {
      const ids = (await ok(b, 'GET', `/api/v1/references/${kind}`)).map((r: { id: string }) => r.id);
      assert.ok(!ids.includes(A.category) && !ids.includes(A.paymentMethod), kind);
    }
    const incomeTypes = (await ok(b, 'GET', '/api/v1/references/income-types')).map((r: { id: string }) => r.id);
    assert.ok(incomeTypes.includes(bIncomeType) && !incomeTypes.includes(A.incomeType));
    assert.deepEqual((await ok(b, 'GET', '/api/v1/users')).map((u: { email: string }) => u.email), ['b@exemple.test']);
    const occurrences = await ok(b, 'GET', '/api/v1/occurrences?from=2027-01-01&to=2027-03-31');
    assert.ok(occurrences.every((o: { name: string }) => o.name.endsWith('B')), JSON.stringify(occurrences));
    const [january] = await ok(b, 'GET', '/api/v1/stats/monthly?from=2027-01&to=2027-01');
    assert.deepEqual(
      { expense: january.expenseCents, income: january.incomeCents, limit: january.limitCents },
      { expense: 700, income: 1000, limit: null },
    );
  });

  it('export, statistiques annuelles et jetons : chacun ne voit que ses données', async () => {
    const csv = await req(b, 'GET', '/api/v1/export/entries.csv');
    assert.equal(csv.statusCode, 200);
    assert.match(csv.body, /Vidéo B/);
    assert.match(csv.body, /Salaire B/);
    assert.doesNotMatch(csv.body, /Vidéo A|Salaire A/);
    const annual = await ok(b, 'GET', '/api/v1/stats/annual?year=2027');
    assert.deepEqual([annual.expenseCents, annual.incomeCents], [8_400, 12_000]);
    assert.deepEqual(await ok(b, 'GET', '/api/v1/auth/tokens'), []);
    assert.deepEqual((await ok(a, 'GET', '/api/v1/auth/tokens')).map((token: { id: string }) => token.id), [A.token]);
  });

  it('foyer : B lit et règle le sien ; la devise de B n’est pas figée par les engagements de A', async () => {
    assert.equal((await ok(b, 'GET', '/api/v1/household')).name, 'Foyer B');
    const fresh = await setupAdmin(app, 'c@exemple.test', 'Foyer C');
    assert.equal((await ok(fresh, 'PATCH', '/api/v1/household', { currency: 'USD' })).currency, 'USD');
    await ok(b, 'PATCH', '/api/v1/household', { name: 'B renommé', monthlyLimitCents: 1 });
    const household = await ok(a, 'GET', '/api/v1/household');
    assert.deepEqual({ name: household.name, limit: household.monthlyLimitCents }, { name: 'Foyer A', limit: 500 });
  });

  it('noms uniques par foyer : B peut créer une catégorie au même nom que A', async () => {
    await ok(b, 'POST', '/api/v1/references/categories', { name: 'Abos A' });
  });

  it('après tout cela, les données de A sont intactes', async () => {
    const commitment = await ok(a, 'GET', `/api/v1/commitments/${A.commitment}`);
    assert.equal(commitment.name, 'Vidéo A');
    assert.equal(commitment.categoryId, A.category);
    assert.equal(commitment.revisions.length, 2);
    assert.equal((await ok(a, 'GET', `/api/v1/incomes/${A.income}`)).name, 'Salaire A');
    const names = (await ok(a, 'GET', '/api/v1/references/categories')).map((r: { name: string }) => r.name);
    assert.equal(names.filter((n: string) => n === 'Abos A').length, 1);
    const users = await ok(a, 'GET', '/api/v1/users');
    assert.ok(users.every((u: { disabled: boolean }) => !u.disabled));
  });

  it('la base refuse aussi un rattachement entre foyers (clés composites)', async () => {
    await assert.rejects(
      app.db.query('UPDATE recurring_entry SET category_id = $1 WHERE id = $2', [A.category, bCommitment]),
      /recurring_entry_category_fkey/,
    );
  });

  it('purge : B ne peut vider que son propre foyer', async () => {
    const refused = await req(b, 'POST', '/api/v1/household/purge', { confirm: 'Foyer A', password: PASSWORD });
    assert.equal(refused.statusCode, 422);
    assert.equal(refused.json().errors[0].code, 'confirmation_mismatch');
    const purged = await req(b, 'POST', '/api/v1/household/purge', { confirm: 'B renommé', password: PASSWORD });
    assert.equal(purged.statusCode, 204);
    assert.deepEqual(await ok(b, 'GET', '/api/v1/commitments'), []);
    assert.equal((await ok(a, 'GET', `/api/v1/commitments/${A.commitment}`)).name, 'Vidéo A');
  });
});
