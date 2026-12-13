import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, setupAdmin, testApp } from './helpers.ts';

type Auth = { authorization: string };
const KINDS = ['categories', 'payment-methods', 'income-types'] as const;

describe('références : catégories, moyens de paiement, types de revenu', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let user: Auth;
  before(async () => {
    app = await testApp();
    await setupAdmin(app);
    user = await createUser(app);
  });
  after(() => app.close());

  const create = (kind: string, name: string) =>
    app.inject({ method: 'POST', url: `/api/v1/references/${kind}`, headers: user, payload: { name } });

  for (const kind of KINDS) {
    it(`${kind} : un utilisateur crée, liste triée, renomme et supprime`, async () => {
      const created = await create(kind, 'Zèbre');
      assert.equal(created.statusCode, 201);
      await create(kind, 'abeille');
      const list = await app.inject({ url: `/api/v1/references/${kind}`, headers: user });
      const names = list.json().map((r: { name: string }) => r.name);
      assert.deepEqual(names.filter((n: string) => ['abeille', 'Zèbre'].includes(n)), ['abeille', 'Zèbre']);
      const { id } = created.json();
      const renamed = await app.inject({
        method: 'PATCH',
        url: `/api/v1/references/${kind}/${id}`,
        headers: user,
        payload: { name: 'Zébu' },
      });
      assert.deepEqual(renamed.json(), { id, name: 'Zébu' });
      const removed = await app.inject({ method: 'DELETE', url: `/api/v1/references/${kind}/${id}`, headers: user });
      assert.equal(removed.statusCode, 204);
      const again = await app.inject({ method: 'DELETE', url: `/api/v1/references/${kind}/${id}`, headers: user });
      assert.equal(again.statusCode, 404);
    });
  }

  it('nom déjà pris (409 name_taken), à la création comme au renommage', async () => {
    await create('categories', 'Maison');
    const other = (await create('categories', 'Loisirs')).json().id;
    assert.equal((await create('categories', 'Maison')).json().code, 'name_taken');
    const rename = await app.inject({
      method: 'PATCH',
      url: `/api/v1/references/categories/${other}`,
      headers: user,
      payload: { name: 'Maison' },
    });
    assert.equal(rename.statusCode, 409);
  });

  it('suppression refusée si utilisée par un abonnement (409 in_use)', async () => {
    const category = (await create('categories', 'Vidéo à la demande')).json().id;
    const method = (await create('payment-methods', 'Carte de magasin')).json().id;
    const commitment = await app.inject({
      method: 'POST',
      url: '/api/v1/commitments',
      headers: user,
      payload: {
        name: 'Vidéo',
        categoryId: category,
        paymentMethodId: method,
        billing: { amountCents: 999, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } },
      },
    });
    assert.equal(commitment.statusCode, 201);
    assert.equal(commitment.json().categoryId, category);
    for (const [kind, id] of [['categories', category], ['payment-methods', method]]) {
      const refused = await app.inject({ method: 'DELETE', url: `/api/v1/references/${kind}/${id}`, headers: user });
      assert.equal(refused.statusCode, 409, kind);
      assert.equal(refused.json().code, 'in_use');
    }
  });

  it('type inconnu (422), nom vide (422)', async () => {
    assert.equal((await app.inject({ url: '/api/v1/references/autres', headers: user })).statusCode, 422);
    assert.equal((await create('categories', '')).statusCode, 422);
  });
});
