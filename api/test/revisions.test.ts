import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { LIMITS } from '../src/limits.ts';
import { createUser, setupAdmin, testApp } from './helpers.ts';

type Auth = { authorization: string };
const monthly = (anchorDate: string) => ({ cycleUnit: 'month', cycleInterval: 1, anchorDate });
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

describe('correction et suppression d’une révision', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let user: Auth;
  before(async () => {
    app = await testApp({ now: () => new Date('2027-01-01T12:00:00Z') });
    admin = await setupAdmin(app);
    user = await createUser(app);
  });
  after(() => app.close());

  async function commitment(anchorDate: string, amountCents = 1000) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/commitments',
      headers: user,
      payload: { name: 'Abonnement', billing: { amountCents, schedule: monthly(anchorDate) } },
    });
    const body = response.json();
    return { id: body.id as string, first: body.revisions[0].id as string };
  }
  const add = async (id: string, payload: object) =>
    (await app.inject({ method: 'POST', url: `/api/v1/entries/${id}/revisions`, headers: user, payload })).json().id as string;
  const put = (id: string, revisionId: string, payload: object, headers: Auth = user) =>
    app.inject({ method: 'PUT', url: `/api/v1/entries/${id}/revisions/${revisionId}`, headers, payload });
  const remove = (id: string, revisionId: string, headers: Auth = admin) =>
    app.inject({ method: 'DELETE', url: `/api/v1/entries/${id}/revisions/${revisionId}`, headers });
  const stats = async (from: string, to: string) =>
    (await app.inject({ url: `/api/v1/stats/monthly?from=${from}&to=${to}`, headers: user })).json().map(
      (m: { expenseCents: number }) => m.expenseCents,
    );
  const revisions = async (id: string) =>
    (await app.inject({ url: `/api/v1/commitments/${id}`, headers: user })).json().revisions;

  it('ancre saisie au 15/01 au lieu du 05/01, prix changé au 01/03, première corrigée au 05/01', async () => {
    const { id, first } = await commitment('2027-01-15', 1000);
    await add(id, { effectiveFrom: '2027-03-01', amountCents: 1500 });
    const fixed = await put(id, first, { effectiveFrom: '2027-01-05', amountCents: 1000, schedule: monthly('2027-01-05') });
    assert.equal(fixed.statusCode, 200);
    assert.deepEqual(fixed.json().schedule, monthly('2027-01-05'));
    const occurrences = await app.inject({ url: '/api/v1/commitments/' + id, headers: user });
    assert.deepEqual(occurrences.json().nextOccurrence, { date: '2027-01-05', amountCents: 1000 });
    // 05/01 et 05/02 à l'ancien prix ; 05/03 au nouveau.
    assert.deepEqual(await stats('2027-01', '2027-03'), [1000, 1000, 1500]);
    await app.inject({ method: 'DELETE', url: `/api/v1/commitments/${id}`, headers: admin });
  });

  it('corriger un prix : tout utilisateur, montant remplacé, périodicité héritée si omise', async () => {
    const { id } = await commitment('2027-01-31', 1000);
    const price = await add(id, { effectiveFrom: '2027-03-01', amountCents: 1500 });
    const fixed = await put(id, price, { effectiveFrom: '2027-03-01', amountCents: 1450 });
    assert.equal(fixed.statusCode, 200);
    assert.equal(fixed.json().schedule, null);
    assert.deepEqual(await stats('2027-02', '2027-04'), [1000, 1450, 1450]);
    await app.inject({ method: 'DELETE', url: `/api/v1/commitments/${id}`, headers: admin });
  });

  it('supprimer une révision qui changeait la périodicité : la précédente reprend, y compris après les prix suivants', async () => {
    const { id } = await commitment('2027-01-10', 1000);
    const change = await add(id, {
      effectiveFrom: '2027-02-01',
      amountCents: 12000,
      schedule: { cycleUnit: 'year', cycleInterval: 1, anchorDate: '2027-02-20' },
    });
    await add(id, { effectiveFrom: '2027-04-01', amountCents: 1300 });
    assert.deepEqual(await stats('2027-01', '2027-05'), [1000, 12000, 0, 0, 0]);
    assert.equal((await remove(id, change)).statusCode, 204);
    assert.deepEqual(await stats('2027-01', '2027-05'), [1000, 1000, 1000, 1300, 1300]);
    assert.equal((await revisions(id)).length, 2);
    await app.inject({ method: 'DELETE', url: `/api/v1/commitments/${id}`, headers: admin });
  });

  it('première révision : périodicité obligatoire, date = ancre, jamais après la deuxième', async () => {
    const { id, first } = await commitment('2027-01-15');
    await add(id, { effectiveFrom: '2027-03-01', amountCents: 2000 });
    const cases: [object, string][] = [
      [{ effectiveFrom: '2027-01-15', amountCents: 1000 }, 'schedule_required'],
      [{ effectiveFrom: '2027-01-15', amountCents: 1000, schedule: null }, 'schedule_required'],
      [{ effectiveFrom: '2027-01-10', amountCents: 1000, schedule: monthly('2027-01-15') }, 'invalid_first_revision'],
      [{ effectiveFrom: '2027-03-05', amountCents: 1000, schedule: monthly('2027-03-05') }, 'invalid_first_revision'],
      [{ effectiveFrom: '2027-03-01', amountCents: 1000, schedule: monthly('2027-03-01') }, 'invalid_first_revision'],
    ];
    for (const [payload, code] of cases) {
      const response = await put(id, first, payload);
      assert.equal(response.statusCode, 422, JSON.stringify(payload));
      assert.equal(response.json().code, code);
    }
  });

  it('autre révision : pas avant la première, ancre pas avant sa date, pas deux à la même date', async () => {
    const { id } = await commitment('2027-01-15');
    const a = await add(id, { effectiveFrom: '2027-03-01', amountCents: 2000 });
    await add(id, { effectiveFrom: '2027-05-01', amountCents: 3000 });
    const before = await put(id, a, { effectiveFrom: '2027-01-01', amountCents: 2000 });
    assert.equal(before.json().code, 'before_first_revision');
    const anchor = await put(id, a, { effectiveFrom: '2027-03-01', amountCents: 2000, schedule: monthly('2027-02-01') });
    assert.equal(anchor.json().code, 'anchor_before_effective');
    for (const effectiveFrom of ['2027-05-01', '2027-01-15']) {
      const duplicate = await put(id, a, { effectiveFrom, amountCents: 2000 });
      assert.equal(duplicate.statusCode, 409, effectiveFrom);
      assert.equal(duplicate.json().code, 'duplicate_effective_date');
    }
  });

  it('deux ajouts simultanés ne dépassent pas le plafond de révisions', async () => {
    const { id } = await commitment('2027-01-15');
    await app.db.query(
      `INSERT INTO revision (entry_id, effective_from, amount_cents)
       SELECT $1, DATE '2027-01-15' + day, 1000 FROM generate_series(1, $2) AS day`,
      [id, LIMITS.revisions - 2],
    );
    const locker = await app.db.connect();
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM recurring_entry WHERE id = $1 FOR UPDATE', [id]);
    const requests = ['2035-02-01', '2035-03-01'].map((effectiveFrom) =>
      app.inject({
        method: 'POST', url: `/api/v1/entries/${id}/revisions`, headers: user,
        payload: { effectiveFrom, amountCents: 1500 },
      }),
    );
    try {
      let waiting = 0;
      const until = Date.now() + 4000;
      while (waiting !== 2 && Date.now() < until) {
        const { rows } = await app.db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        waiting = rows[0]?.n ?? 0;
        if (waiting !== 2) await delay(20);
      }
      assert.equal(waiting, 2, 'les deux écritures attendent sur le même engagement');
    } finally {
      await locker.query('ROLLBACK');
      locker.release();
    }
    const responses = await Promise.all(requests);
    assert.deepEqual(responses.map(({ statusCode }) => statusCode).sort(), [201, 409]);
    assert.equal((await revisions(id)).length, LIMITS.revisions);
  });

  it('suppression : admin seul (403), première révision refusée (409 first_revision)', async () => {
    const { id, first } = await commitment('2027-01-15');
    const price = await add(id, { effectiveFrom: '2027-03-01', amountCents: 2000 });
    assert.equal((await remove(id, price, user)).statusCode, 403);
    const refused = await remove(id, first);
    assert.equal(refused.statusCode, 409);
    assert.equal(refused.json().code, 'first_revision');
    assert.equal((await remove(id, price)).statusCode, 204);
    assert.equal((await remove(id, price)).statusCode, 404);
  });

  it('404 : engagement inconnu, ou révision d’un autre engagement', async () => {
    const a = await commitment('2027-01-15');
    const b = await commitment('2027-01-20');
    const payload = { effectiveFrom: '2027-01-15', amountCents: 1, schedule: monthly('2027-01-15') };
    assert.equal((await put(UNKNOWN, a.first, payload)).statusCode, 404);
    assert.equal((await put(b.id, a.first, payload)).statusCode, 404);
    assert.equal((await remove(b.id, a.first)).statusCode, 404);
  });
});
