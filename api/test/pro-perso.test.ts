// #105 : option pro/perso, marqueur sur les entrées, totaux séparés et limite sur le perso.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, setupAdmin, testApp, type Auth } from './helpers.ts';

const monthly = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' };

describe('dépenses et revenus pro / perso (#105)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let incomeTypeId: string;

  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    incomeTypeId = (await app.inject({ url: '/api/v1/references/income-types', headers: admin })).json()[0].id;
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: admin, payload });
    await post('/api/v1/commitments', { name: 'Perso', billing: { amountCents: 1000, schedule: monthly } });
    await post('/api/v1/commitments', { name: 'Pro', professional: true, billing: { amountCents: 2000, schedule: monthly } });
    await post('/api/v1/incomes', { name: 'Salaire perso', incomeTypeId, beneficiaryName: 'Perso', billing: { amountCents: 5000, schedule: monthly } });
    await post('/api/v1/incomes', { name: 'Salaire pro', professional: true, incomeTypeId, beneficiaryName: 'Pro', billing: { amountCents: 3000, schedule: monthly } });
    await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { monthlyLimitCents: 1500 } });
  });
  after(() => app.close());

  const household = () => app.inject({ url: '/api/v1/household', headers: admin });
  const toggle = (proEnabled: boolean, headers: Auth = admin) =>
    app.inject({ method: 'PATCH', url: '/api/v1/household', headers, payload: { proEnabled } });
  const stats = () => app.inject({ url: '/api/v1/stats/monthly?from=2027-01&to=2027-01', headers: admin }).then((r) => r.json()[0]);

  it('option par foyer, désactivée par défaut, admin seulement ; le marqueur est rendu', async () => {
    assert.equal((await household()).json().proEnabled, false);
    const member = await createUser(app, 'membre');
    assert.equal((await toggle(true, member)).statusCode, 403);
    const commitments = (await app.inject({ url: '/api/v1/commitments', headers: admin })).json();
    assert.deepEqual(commitments.map((c: { name: string; professional: boolean }) => [c.name, c.professional]), [
      ['Perso', false],
      ['Pro', true],
    ]);
    const incomes = (await app.inject({ url: '/api/v1/incomes', headers: admin })).json();
    assert.deepEqual(incomes.map((c: { name: string; professional: boolean }) => [c.name, c.professional]), [
      ['Salaire perso', false],
      ['Salaire pro', true],
    ]);
  });

  it('option coupée : limite sur tout ; option active : limite sur le perso et totaux séparés', async () => {
    const before = await stats();
    assert.equal(before.overLimit, true, '3000 > 1500');
    assert.equal(before.byScope, undefined);

    assert.equal((await toggle(true)).statusCode, 200);
    assert.equal((await household()).json().proEnabled, true);
    const after = await stats();
    assert.equal(after.expenseCents, 3000);
    assert.equal(after.incomeCents, 8000);
    assert.equal(after.overLimit, false, 'le perso (1000) reste sous la limite');
    assert.deepEqual(after.byScope, {
      personal: { expenseCents: 1000, incomeCents: 5000 },
      professional: { expenseCents: 2000, incomeCents: 3000 },
    });
  });

  it('bilan annuel : mêmes totaux séparés, détail par catégorie sur l’ensemble', async () => {
    const annual = (await app.inject({ url: '/api/v1/stats/annual?year=2027', headers: admin })).json();
    assert.equal(annual.expenseCents, 36000);
    assert.equal(annual.incomeCents, 96000);
    assert.deepEqual(annual.byScope, {
      personal: { expenseCents: 12000, incomeCents: 60000 },
      professional: { expenseCents: 24000, incomeCents: 36000 },
    });
    assert.equal(annual.byCategory.reduce((sum: number, c: { expenseCents: number }) => sum + c.expenseCents, 0), 36000);
  });

  it('échéances : le marqueur accompagne chaque échéance', async () => {
    const occurrences = (await app.inject({ url: '/api/v1/occurrences?from=2027-01-01&to=2027-01-31', headers: admin })).json();
    assert.deepEqual(
      occurrences.map((o: { name: string; professional: boolean }) => [o.name, o.professional]).sort(),
      [
        ['Perso', false],
        ['Pro', true],
        ['Salaire perso', false],
        ['Salaire pro', true],
      ].sort(),
    );
  });

  it('désactiver ne perd pas les marqueurs ; les totaux complets reviennent sans byScope', async () => {
    assert.equal((await toggle(false)).statusCode, 200);
    const off = await stats();
    assert.equal(off.overLimit, true);
    assert.equal(off.byScope, undefined);
    const pro = (await app.inject({ url: '/api/v1/commitments', headers: admin })).json().find((c: { name: string }) => c.name === 'Pro');
    assert.equal(pro.professional, true);
  });

  it('changer le marqueur par PATCH, et le remettre à faux', async () => {
    const id = (await app.inject({ url: '/api/v1/commitments', headers: admin })).json()[0].id;
    const patch = (payload: object) => app.inject({ method: 'PATCH', url: `/api/v1/commitments/${id}`, headers: admin, payload });
    assert.equal((await patch({ professional: true })).json().professional, true);
    assert.equal((await patch({ professional: false })).json().professional, false);
  });
});
