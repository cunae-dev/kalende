// Rejoindre un espace (#139) pendant que le compte, sa session ou son espace changent. Un verrou tenu
// par le test force le chevauchement : la demande est authentifiée, attend, puis découvre le changement.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it, mock } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { createUser, PUBLIC_URL, setupAdmin, testApp, type Auth } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;

describe('rejoindre un espace : changements simultanés', () => {
  let app: App;
  let inviter: Auth;
  let guest: Auth;
  beforeEach(async () => {
    await app?.close();
    app = await testApp();
    inviter = await setupAdmin(app, 'admin@exemple.test', 'Maison');
    guest = await setupAdmin(app, 'ninon@exemple.test', 'Appartement');
    await app.mail?.idle();
  });
  after(() => app.close());

  const post = (url: string, payload: object, headers: Auth) =>
    app.inject({ method: 'POST', url: `/api/v1${url}`, payload, headers });
  const join = (token: string, headers: Auth, deleteHousehold?: boolean) =>
    post('/auth/join', { token, ...(deleteHousehold === undefined ? {} : { deleteHousehold }) }, headers);

  async function invite(email: string, by: Auth, role = 'user'): Promise<string> {
    app.mailer.sent.length = 0;
    assert.equal((await post('/users', { access: 'invitation', email, displayName: 'Invité', role }, by)).statusCode, 202);
    await app.mail?.idle();
    const match = new RegExp(`${PUBLIC_URL}/rejoindre\\?token=([^,\\s]+)`).exec(app.mailer.sent.at(-1)?.text ?? '');
    assert.ok(match, 'mail « rejoindre » attendu');
    return decodeURIComponent(match[1] as string);
  }

  /** Espaces et invitations encore utilisables : identiques après un refus. */
  async function state(): Promise<{ households: string[]; invitations: number }> {
    const { rows } = await app.db.query(
      `SELECT (SELECT json_agg(name ORDER BY name) FROM household) AS households,
         (SELECT count(*)::int FROM email_token WHERE purpose = 'invite' AND used_at IS NULL) AS invitations`,
    );
    return rows[0];
  }
  const householdOfEmail = async (email: string) =>
    (
      await app.db.query('SELECT h.name FROM app_user u JOIN household h ON h.id = u.household_id WHERE u.email = $1', [email])
    ).rows[0]?.name;

  async function waitBlocked(expected: number) {
    let blocked = 0;
    const until = Date.now() + 4000;
    while (blocked !== expected && Date.now() < until) {
      const { rows } = await app.db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
      );
      blocked = rows[0]?.n ?? 0;
      if (blocked !== expected) await delay(20);
    }
    assert.equal(blocked, expected, 'les demandes doivent attendre le verrou');
  }

  /** Lance les demandes pendant que `lock` tient ses verrous (par défaut tous les espaces), applique `change`, puis libère. */
  async function overlapping<T>(
    requests: () => PromiseLike<T>[],
    change: (client: pg.PoolClient) => Promise<unknown> = async () => {},
    lock = 'SELECT id FROM household ORDER BY id FOR UPDATE',
  ): Promise<T[]> {
    const locker = await app.db.connect();
    let pending: Promise<T[]> | undefined;
    try {
      await locker.query('BEGIN');
      await locker.query(lock);
      const started = requests();
      pending = Promise.all(started);
      await waitBlocked(started.length);
      await change(locker);
      await locker.query('COMMIT');
    } catch (error) {
      await locker.query('ROLLBACK');
      await pending?.catch(() => {});
      throw error;
    } finally {
      locker.release();
    }
    return pending;
  }

  const NINON = "email = 'ninon@exemple.test'";
  const stale = [
    {
      name: 'session fermée entre-temps',
      sql: `DELETE FROM session WHERE user_id = (SELECT id FROM app_user WHERE ${NINON})`,
      status: 401,
      code: 'unauthorized',
    },
    {
      name: 'session expirée entre-temps',
      sql: `UPDATE session SET expires_at = clock_timestamp() WHERE user_id = (SELECT id FROM app_user WHERE ${NINON})`,
      status: 401,
      code: 'unauthorized',
    },
    { name: 'compte désactivé entre-temps', sql: `UPDATE app_user SET disabled_at = now() WHERE ${NINON}`, status: 401, code: 'unauthorized' },
    {
      name: 'adresse changée entre-temps',
      sql: `UPDATE app_user SET email = 'autre@exemple.test' WHERE ${NINON}`,
      status: 409,
      code: 'wrong_account',
    },
    {
      name: 'compte déjà passé dans un autre espace : la suppression confirmée ne vise ni l’ancien ni le nouveau',
      sql: `UPDATE app_user SET household_id = (SELECT id FROM household WHERE name = 'Studio') WHERE ${NINON}`,
      status: 409,
      code: 'household_deletion_required',
    },
  ];
  for (const { name, sql, status, code } of stale) {
    it(`${name} : refus, rien d’autre ne change`, async () => {
      await setupAdmin(app, 'studio@exemple.test', 'Studio');
      const token = await invite('ninon@exemple.test', inviter);
      const [response] = await overlapping(
        () => [join(token, guest, true)],
        (client) => client.query(sql),
      );
      assert.equal(response?.statusCode, status, response?.body ?? '');
      assert.equal(response?.json().code, code);
      const { households, invitations } = await state();
      assert.deepEqual(households, ['Appartement', 'Maison', 'Studio']);
      assert.equal(invitations, 1, 'le lien reste utilisable');
      assert.notEqual(await householdOfEmail('ninon@exemple.test'), 'Maison');
    });
  }

  it('devenu seul admin entre-temps : refusé, l’espace ne reste pas sans admin', async () => {
    await createUser(app, 'maud', guest);
    // Au départ : maud administre, ninon est simple membre. Les rôles s'inversent pendant l'attente.
    await app.db.query("UPDATE app_user SET role = CASE WHEN email = 'maud@exemple.test' THEN 'admin' ELSE 'user' END WHERE email IN ('maud@exemple.test', 'ninon@exemple.test')");
    const token = await invite('ninon@exemple.test', inviter);
    const [response] = await overlapping(
      () => [join(token, guest)],
      (client) =>
        client.query("UPDATE app_user SET role = CASE WHEN email = 'maud@exemple.test' THEN 'user' ELSE 'admin' END WHERE email IN ('maud@exemple.test', 'ninon@exemple.test')"),
    );
    assert.equal(response?.statusCode, 409, response?.body ?? '');
    assert.equal(response?.json().code, 'last_admin');
    assert.equal(await householdOfEmail('ninon@exemple.test'), 'Appartement');
  });

  it('invitation acceptée dans l’espace quitté pendant le départ : le nouveau membre garde son espace', async () => {
    assert.equal((await post('/users', { access: 'invitation', email: 'maud@exemple.test', displayName: 'Maud', role: 'user' }, guest)).statusCode, 202);
    const token = await invite('ninon@exemple.test', inviter);
    const [response] = await overlapping(
      () => [join(token, guest, true)],
      undefined,
      // Ce que fait l'acceptation : le compte devient actif, sans verrou sur l'espace.
      `UPDATE app_user SET password_hash = 'empreinte', email = pending_email, pending_email = NULL, email_verified_at = now()
       WHERE pending_email = 'maud@exemple.test'`,
    );
    assert.equal(response?.statusCode, 409, response?.body ?? '');
    assert.equal(response?.json().code, 'last_admin');
    assert.equal(await householdOfEmail('maud@exemple.test'), 'Appartement');
  });

  it('les deux admins partent en même temps : un seul passe, l’autre est le dernier admin', async () => {
    const maud = await createUser(app, 'maud', guest);
    await createUser(app, 'zoe', guest);
    await app.db.query("UPDATE app_user SET role = 'admin' WHERE email = 'maud@exemple.test'");
    const first = await invite('ninon@exemple.test', inviter);
    const second = await invite('maud@exemple.test', inviter);
    const responses = await overlapping(() => [join(first, guest), join(second, maud)]);
    assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 409]);
    assert.equal(responses.find((r) => r.statusCode === 409)?.json().code, 'last_admin');
    const { rows } = await app.db.query(
      "SELECT count(*)::int AS n FROM app_user u JOIN household h ON h.id = u.household_id WHERE h.name = 'Appartement' AND u.role = 'admin'",
    );
    assert.equal(rows[0].n, 1);
  });

  it('double envoi du même lien : un seul départ, l’autre est refusé', async () => {
    const token = await invite('ninon@exemple.test', inviter);
    const responses = await overlapping(() => [join(token, guest, true), join(token, guest, true)]);
    assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 422]);
    assert.equal(responses.find((r) => r.statusCode === 422)?.json().code, 'invalid_token');
    assert.deepEqual((await state()).households, ['Maison']);
  });

  it('deux comptes échangent leurs espaces en même temps : pas d’interblocage', async () => {
    await createUser(app, 'maud', guest);
    await createUser(app, 'zoe', inviter);
    await app.db.query("UPDATE app_user SET role = 'admin' WHERE email IN ('maud@exemple.test', 'zoe@exemple.test')");
    const toMaison = await invite('ninon@exemple.test', inviter);
    const toAppartement = await invite('admin@exemple.test', guest);
    const responses = await overlapping(() => [join(toMaison, guest), join(toAppartement, inviter)]);
    assert.deepEqual(responses.map((r) => r.statusCode), [200, 200], responses.map((r) => r.body).join('\n'));
    assert.equal(await householdOfEmail('ninon@exemple.test'), 'Maison');
    assert.equal(await householdOfEmail('admin@exemple.test'), 'Appartement');
  });

  it('avant les verrous, une seule lecture ; ensuite un seul comptage et aucun nom d’espace', async () => {
    const token = await invite('ninon@exemple.test', inviter);
    const spy = mock.method(pg.Client.prototype, 'query');
    let queries: string[];
    try {
      assert.equal((await join(token, guest, true)).statusCode, 200);
      queries = spy.mock.calls.map((call) => String(call.arguments[0]));
    } finally {
      spy.mock.restore();
    }
    const inside = queries.slice(queries.indexOf('BEGIN') + 1);
    const lock = inside.findIndex((sql) => /FROM household\b.*FOR UPDATE/s.test(sql));
    assert.equal(lock, 1, inside.slice(0, lock + 1).join('\n---\n'));
    assert.equal(inside.filter((sql) => /count\(/.test(sql)).length, 1);
    assert.equal(inside.filter((sql) => /\bname\b.*FROM household/s.test(sql)).length, 0);
  });
});
