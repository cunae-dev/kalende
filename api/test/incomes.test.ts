import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, setupAdmin, testApp } from './helpers.ts';

type Auth = { authorization: string };
const monthly = (anchorDate: string) => ({ cycleUnit: 'month', cycleInterval: 1, anchorDate });
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

describe('revenus', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let user: Auth;
  let userId: string;
  let salary: string;
  before(async () => {
    app = await testApp({ now: () => new Date('2027-02-10T12:00:00Z') });
    admin = await setupAdmin(app);
    user = await createUser(app, 'maud');
    userId = (await app.inject({ url: '/api/v1/auth/me', headers: user })).json().id;
    salary = (
      await app.inject({ method: 'POST', url: '/api/v1/references/income-types', headers: user, payload: { name: 'Freelance' } })
    ).json().id;
  });
  after(() => app.close());

  const create = (payload: object, headers: Auth = user) =>
    app.inject({ method: 'POST', url: '/api/v1/incomes', headers, payload });
  const patch = (id: string, payload: object, headers: Auth = user) =>
    app.inject({ method: 'PATCH', url: `/api/v1/incomes/${id}`, headers, payload });
  const base = (extra: object) => ({
    name: 'Salaire de Maud',
    incomeTypeId: salary,
    billing: { amountCents: 250000, schedule: monthly('2027-01-28') },
    ...extra,
  });

  it('rattaché à un compte : typé, montant, périodicité, prochaine échéance', async () => {
    const response = await create(base({ userId }));
    assert.equal(response.statusCode, 201);
    const body = response.json();
    assert.equal(body.userId, userId);
    assert.equal(body.beneficiaryName, null);
    assert.equal(body.incomeTypeId, salary);
    assert.equal(body.currency, 'EUR');
    assert.equal(body.status, 'active');
    assert.deepEqual(body.schedule, monthly('2027-01-28'));
    assert.deepEqual(body.nextOccurrence, { date: '2027-02-28', amountCents: 250000 });
    assert.equal(body.revisions.length, 1);
  });

  it('rattaché à un prénom sans compte', async () => {
    const response = await create(base({ beneficiaryName: 'Maud' }));
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().userId, null);
    assert.equal(response.json().beneficiaryName, 'Maud');
  });

  it('exactement un rattachement : ni aucun, ni les deux (422)', async () => {
    for (const extra of [{}, { userId, beneficiaryName: 'Maud' }]) {
      const response = await create(base(extra));
      assert.equal(response.statusCode, 422, JSON.stringify(extra));
      assert.equal(response.json().code, 'validation_failed');
    }
  });

  it('compte, type de revenu inconnus ou type absent (422)', async () => {
    assert.deepEqual((await create(base({ userId: UNKNOWN }))).json().errors, [{ field: 'userId', code: 'unknown_reference', message: 'compte inconnu' }]);
    assert.equal((await create(base({ beneficiaryName: 'A', incomeTypeId: UNKNOWN }))).json().errors[0].field, 'incomeTypeId');
    const { incomeTypeId, ...withoutType } = base({ beneficiaryName: 'A' });
    void incomeTypeId;
    assert.equal((await create(withoutType)).statusCode, 422);
    assert.equal((await create(base({ beneficiaryName: '' }))).statusCode, 422);
  });

  it('rattacher à un compte efface le prénom, et inversement ; les deux à la fois : 422', async () => {
    const id = (await create(base({ beneficiaryName: 'Maud' }))).json().id;
    const toUser = await patch(id, { userId });
    assert.equal(toUser.statusCode, 200);
    assert.equal(toUser.json().userId, userId);
    assert.equal(toUser.json().beneficiaryName, null);
    const toName = await patch(id, { beneficiaryName: 'Juju' });
    assert.equal(toName.json().userId, null);
    assert.equal(toName.json().beneficiaryName, 'Juju');
    assert.equal((await patch(id, { userId, beneficiaryName: 'X' })).statusCode, 422);
    const { rows } = await app.db.query('SELECT user_id, beneficiary_name FROM recurring_entry WHERE id = $1', [id]);
    assert.deepEqual(rows[0], { user_id: null, beneficiary_name: 'Juju' });
  });

  it('modifiable par tous, y compris le revenu d’un autre', async () => {
    const other = await createUser(app, 'sam');
    const id = (await create(base({ userId }))).json().id;
    const renamed = await patch(id, { name: 'Salaire J.', notes: 'net' }, other);
    assert.equal(renamed.statusCode, 200);
    assert.equal(renamed.json().name, 'Salaire J.');
    assert.equal(renamed.json().notes, 'net');
  });

  it('liste filtrée par statut, arrêt par date de fin, nouveau montant daté', async () => {
    const id = (await create(base({ beneficiaryName: 'Léo', name: 'Pension' }))).json().id;
    assert.equal((await patch(id, { endDate: '2027-02-01' })).json().status, 'ended');
    const ended = (await app.inject({ url: '/api/v1/incomes?status=ended', headers: user })).json();
    assert.deepEqual(ended.map((i: { id: string }) => i.id), [id]);
    const active = (await app.inject({ url: '/api/v1/incomes?status=active', headers: user })).json();
    assert.ok(active.length > 0 && active.every((i: { status: string }) => i.status === 'active'));

    const raised = (await create(base({ userId, name: 'Prime' }))).json().id;
    const revision = await app.inject({
      method: 'POST',
      url: `/api/v1/entries/${raised}/revisions`,
      headers: user,
      payload: { effectiveFrom: '2027-02-15', amountCents: 260000 },
    });
    assert.equal(revision.statusCode, 201);
    const got = (await app.inject({ url: `/api/v1/incomes/${raised}`, headers: user })).json();
    assert.deepEqual(got.nextOccurrence, { date: '2027-02-28', amountCents: 260000 });
  });

  it('un revenu n’apparaît pas dans les abonnements, et inversement', async () => {
    const id = (await create(base({ userId }))).json().id;
    assert.equal((await app.inject({ url: `/api/v1/commitments/${id}`, headers: user })).statusCode, 404);
    const commitments = (await app.inject({ url: '/api/v1/commitments', headers: user })).json();
    assert.ok(commitments.every((c: { id: string }) => c.id !== id));
  });

  it('suppression réservée à l’admin (403), puis 404', async () => {
    const id = (await create(base({ userId }))).json().id;
    const remove = (headers: Auth) => app.inject({ method: 'DELETE', url: `/api/v1/incomes/${id}`, headers });
    assert.equal((await remove(user)).statusCode, 403);
    assert.equal((await remove(admin)).statusCode, 204);
    assert.equal((await remove(admin)).statusCode, 404);
  });

  it('type de revenu utilisé : suppression refusée (409 in_use)', async () => {
    const refused = await app.inject({ method: 'DELETE', url: `/api/v1/references/income-types/${salary}`, headers: user });
    assert.equal(refused.statusCode, 409);
  });
});
