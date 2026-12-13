import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, setupAdmin, testApp } from './helpers.ts';

type Auth = { authorization: string };

// Horloge fixe : le 2027-02-10 à Paris.
const now = () => new Date('2027-02-10T12:00:00Z');
const monthly = (anchorDate: string) => ({ cycleUnit: 'month', cycleInterval: 1, anchorDate });

describe('abonnements', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: { authorization: string };
  let user: { authorization: string };
  before(async () => {
    app = await testApp({ now });
    admin = await setupAdmin(app);
    user = await createUser(app);
  });
  after(() => app.close());

  const create = (headers: Auth, payload: object) =>
    app.inject({ method: 'POST', url: '/api/v1/commitments', headers, payload });

  it('crée un abonnement avec prix et périodicité', async () => {
    const response = await create(user, {
      name: 'Streaming',
      notes: 'offre famille',
      billing: { amountCents: 1399, schedule: monthly('2027-01-31') },
    });
    assert.equal(response.statusCode, 201);
    const body = response.json();
    assert.deepEqual(
      { ...body, id: undefined, revisions: undefined },
      {
        id: undefined,
        revisions: undefined,
        name: 'Streaming',
        currency: 'EUR',
        status: 'active',
        endDate: null,
        notes: 'offre famille',
        professional: false,
        schedule: monthly('2027-01-31'),
        nextOccurrence: { date: '2027-02-28', amountCents: 1399 },
        categoryId: null,
        paymentMethodId: null,
        iconVersion: null,
      },
    );
    assert.equal(body.revisions.length, 1);
    assert.deepEqual(
      { ...body.revisions[0], id: undefined },
      { id: undefined, effectiveFrom: '2027-01-31', amountCents: 1399, schedule: monthly('2027-01-31') },
    );
  });

  it('refuse un montant décimal, négatif, une date invalide, un champ inconnu (422)', async () => {
    const bad = [
      { name: 'X', billing: { amountCents: 9.99, schedule: monthly('2027-01-01') } },
      { name: 'X', billing: { amountCents: -1, schedule: monthly('2027-01-01') } },
      { name: 'X', billing: { amountCents: 100, schedule: monthly('2027-02-30') } },
      { name: 'X', billing: { amountCents: 100, schedule: { ...monthly('2027-01-01'), cycleUnit: 'day' } } },
      { name: 'X', billing: { amountCents: 100 } },
      { name: '', billing: { amountCents: 100, schedule: monthly('2027-01-01') } },
      { name: 'X', colour: 'bleu', billing: { amountCents: 100, schedule: monthly('2027-01-01') } },
      { name: 'X', categoryId: '00000000-0000-4000-8000-000000000000', billing: { amountCents: 1, schedule: monthly('2027-01-01') } },
    ];
    for (const payload of bad) {
      const response = await create(user, payload);
      assert.equal(response.statusCode, 422, JSON.stringify(payload));
      assert.equal(response.json().code, 'validation_failed');
    }
  });

  it('liste, lit, modifie et arrête par date de fin', async () => {
    const id = (await create(user, { name: 'Salle de sport', billing: { amountCents: 3000, schedule: monthly('2026-06-05') } })).json().id;
    const list = await app.inject({ url: '/api/v1/commitments', headers: user });
    assert.equal(list.statusCode, 200);
    assert.ok(list.json().some((c: { id: string }) => c.id === id));

    const renamed = await app.inject({ method: 'PATCH', url: `/api/v1/commitments/${id}`, headers: user, payload: { name: 'Sport' } });
    assert.equal(renamed.statusCode, 200);
    assert.equal(renamed.json().name, 'Sport');

    const stopped = await app.inject({ method: 'PATCH', url: `/api/v1/commitments/${id}`, headers: user, payload: { endDate: '2027-02-01' } });
    assert.equal(stopped.json().status, 'ended');
    assert.equal(stopped.json().nextOccurrence, null);
    assert.equal(stopped.json().endDate, '2027-02-01');

    const ended = await app.inject({ url: '/api/v1/commitments?status=ended', headers: user });
    assert.deepEqual(ended.json().map((c: { id: string }) => c.id), [id]);
    const active = await app.inject({ url: '/api/v1/commitments?status=active', headers: user });
    assert.ok(active.json().every((c: { status: string }) => c.status === 'active'));

    const resumed = await app.inject({ method: 'PATCH', url: `/api/v1/commitments/${id}`, headers: user, payload: { endDate: null } });
    assert.equal(resumed.json().status, 'active');
    assert.equal((await app.inject({ url: `/api/v1/commitments/${id}`, headers: user })).json().name, 'Sport');
  });

  it('refuse une modification vide ou un champ inconnu (422), 404 si absent', async () => {
    const id = (await create(user, { name: 'A', billing: { amountCents: 1, schedule: monthly('2027-01-01') } })).json().id;
    const patch = (payload: object, target = id) =>
      app.inject({ method: 'PATCH', url: `/api/v1/commitments/${target}`, headers: user, payload });
    assert.equal((await patch({})).statusCode, 422);
    assert.equal((await patch({ amountCents: 5 })).statusCode, 422);
    assert.equal((await patch({ name: 'B' }, '00000000-0000-4000-8000-000000000000')).statusCode, 404);
    assert.equal((await app.inject({ url: '/api/v1/commitments/pas-un-uuid', headers: user })).statusCode, 422);
  });

  it('change le prix à partir d’une date, la périodicité reste', async () => {
    const id = (await create(user, { name: 'Box', billing: { amountCents: 2999, schedule: monthly('2027-01-31') } })).json().id;
    const revise = (payload: object) =>
      app.inject({ method: 'POST', url: `/api/v1/entries/${id}/revisions`, headers: user, payload });
    const created = await revise({ effectiveFrom: '2027-02-15', amountCents: 3499 });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().schedule, null);
    const body = (await app.inject({ url: `/api/v1/commitments/${id}`, headers: user })).json();
    assert.deepEqual(body.nextOccurrence, { date: '2027-02-28', amountCents: 3499 });
    assert.deepEqual(body.schedule, monthly('2027-01-31'));
    assert.equal(body.revisions.length, 2);

    assert.equal((await revise({ effectiveFrom: '2027-02-15', amountCents: 1 })).json().code, 'duplicate_effective_date');
    assert.equal((await revise({ effectiveFrom: '2027-01-01', amountCents: 1 })).json().code, 'before_first_revision');
    const anchor = await revise({ effectiveFrom: '2027-05-01', amountCents: 1, schedule: monthly('2027-04-01') });
    assert.equal(anchor.statusCode, 422);
    assert.equal(anchor.json().code, 'anchor_before_effective');
  });

  it('suppression réservée à l’admin (403), puis 404', async () => {
    const id = (await create(user, { name: 'À supprimer', billing: { amountCents: 100, schedule: monthly('2027-01-01') } })).json().id;
    const remove = (headers: Auth) => app.inject({ method: 'DELETE', url: `/api/v1/commitments/${id}`, headers });
    assert.equal((await remove(user)).statusCode, 403);
    assert.equal((await remove(admin)).statusCode, 204);
    assert.equal((await remove(admin)).statusCode, 404);
    const { rows } = await app.db.query('SELECT 1 FROM revision WHERE entry_id = $1', [id]);
    assert.equal(rows.length, 0);
  });

  it('401 sans jeton', async () => {
    assert.equal((await app.inject('/api/v1/commitments')).statusCode, 401);
  });
});
