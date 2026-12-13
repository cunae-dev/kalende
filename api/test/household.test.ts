import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createUser, setupAdmin, testApp } from './helpers.ts';

type Auth = { authorization: string };

describe('réglages du foyer et limite mensuelle', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: { authorization: string };
  let user: { authorization: string };
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    user = await createUser(app);
  });
  after(() => app.close());

  const patch = (headers: Auth, payload: object) =>
    app.inject({ method: 'PATCH', url: '/api/v1/household', headers, payload });

  it('l’admin règle et retire la limite (null)', async () => {
    const set = await patch(admin, { monthlyLimitCents: 10000 });
    assert.equal(set.statusCode, 200);
    assert.equal(set.json().monthlyLimitCents, 10000);
    assert.equal((await patch(admin, { name: 'Chez nous' })).json().monthlyLimitCents, 10000);
    const removed = await patch(admin, { monthlyLimitCents: null });
    assert.equal(removed.json().monthlyLimitCents, null);
    assert.equal(removed.json().name, 'Chez nous');
  });

  it('un utilisateur lit le foyer mais ne le règle pas (403)', async () => {
    assert.equal((await app.inject({ url: '/api/v1/household', headers: user })).statusCode, 200);
    assert.equal((await patch(user, { monthlyLimitCents: 1 })).statusCode, 403);
  });

  it('refuse une limite négative, décimale ou en texte (422)', async () => {
    for (const monthlyLimitCents of [-1, 10.5, '100']) {
      assert.equal((await patch(admin, { monthlyLimitCents })).statusCode, 422);
    }
    assert.equal((await patch(admin, {})).statusCode, 422);
  });

  it('le premier abonnement prend la devise du foyer après une modification en cours', async () => {
    const headers = await setupAdmin(app, 'concurrence@exemple.test', 'Foyer concurrence');
    const locker = await app.db.connect();
    await locker.query('BEGIN');
    await locker.query("SELECT id FROM household WHERE name = 'Foyer concurrence' FOR UPDATE");
    await locker.query("UPDATE household SET currency = 'USD' WHERE name = 'Foyer concurrence'");
    const pending = app.inject({
      method: 'POST', url: '/api/v1/commitments', headers,
      payload: { name: 'Premier abonnement', billing: {
        amountCents: 500, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' },
      } },
    });
    try {
      let waiting = false;
      const until = Date.now() + 4000;
      while (!waiting && Date.now() < until) {
        const { rows } = await app.db.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        waiting = rows.length > 0;
        if (!waiting) await delay(20);
      }
      assert.equal(waiting, true, 'la création attend la modification du foyer');
    } finally {
      await locker.query('COMMIT');
      locker.release();
    }
    const response = await pending;
    assert.equal(response.statusCode, 201, response.body);
    assert.equal(response.json().currency, 'USD');
  });

  it('devise figée dès qu’un abonnement existe (409)', async () => {
    assert.equal((await patch(admin, { currency: 'USD' })).statusCode, 200);
    await app.db.query(
      "INSERT INTO recurring_entry (direction, name, currency, household_id) SELECT 'expense', 'Musique', 'USD', id FROM household WHERE name = 'Chez nous'",
    );
    const locked = await patch(admin, { currency: 'EUR' });
    assert.equal(locked.statusCode, 409);
    assert.equal(locked.json().code, 'currency_locked');
  });
});
