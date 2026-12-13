// Supprimer son compte, purger son espace (#112), modifier un membre ou lui donner un mot de passe
// provisoire pendant que le compte, sa session, son rôle ou
// son espace changent. Un verrou tenu par le test force le chevauchement : la demande est
// authentifiée, attend, puis découvre le changement. Périmée, elle ne doit rien modifier.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type pg from 'pg';
import { buildApp } from '../src/app.ts';
import { createUser, login, PASSWORD, PUBLIC_URL, SECRET, setupAdmin, testApp, type Auth } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;
type Reply = Awaited<ReturnType<App['inject']>>;

const ESPACE = "SELECT id FROM household WHERE name = 'Appartement' FOR UPDATE";
const NINON = "email = 'ninon@exemple.test'";
const NINON_ID = `(SELECT id FROM app_user WHERE ${NINON})`;
const MAISON = "(SELECT id FROM household WHERE name = 'Maison')";
/** Comme « rejoindre un espace » : les revenus du compte restent liés à l’ancien, ils partent d’abord. */
const MOVE = `DELETE FROM recurring_entry WHERE user_id = ${NINON_ID};
   UPDATE app_user SET household_id = ${MAISON} WHERE ${NINON}`;

describe('compte et membres : changements simultanés', () => {
  let app: App;
  /** Même base, en mode auto-hébergé : seul mode où le mot de passe provisoire existe. */
  let selfhost: Awaited<ReturnType<typeof buildApp>>;
  let maison: Auth;
  /** Admin de « Appartement », auteur des demandes. */
  let ninon: Auth;
  /** Second admin actif de « Appartement ». */
  let zoe: Auth;
  let zoeId: string;
  let maudId: string;

  const me = async (headers: Auth) => (await app.inject({ url: '/api/v1/auth/me', headers })).json();
  const patchUser = (headers: Auth, id: string, payload: object) =>
    app.inject({ method: 'PATCH', url: `/api/v1/users/${id}`, headers, payload });
  const deleteMe = (headers: Auth, deleteHousehold?: boolean) =>
    app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/me',
      headers,
      payload: { password: PASSWORD, ...(deleteHousehold === undefined ? {} : { deleteHousehold }) },
    });

  const purge = (headers: Auth, confirm = 'Appartement') =>
    app.inject({ method: 'POST', url: '/api/v1/household/purge', headers, payload: { confirm, password: PASSWORD } });
  const temporaryPassword = (headers: Auth, id: string) =>
    selfhost.inject({ method: 'POST', url: `/api/v1/users/${id}/temporary-password`, headers });

  beforeEach(async () => {
    await selfhost?.close();
    await app?.close();
    app = await testApp();
    selfhost = await buildApp({ db: app.db, mode: 'standalone', secret: SECRET, mail: null });
    maison = await setupAdmin(app, 'admin@exemple.test', 'Maison');
    ninon = await setupAdmin(app, 'ninon@exemple.test', 'Appartement');
    zoe = await createUser(app, 'zoe', ninon);
    zoeId = (await me(zoe)).id;
    maudId = (await me(await createUser(app, 'maud', ninon))).id;
    assert.equal((await patchUser(ninon, zoeId, { role: 'admin' })).statusCode, 200);
    const incomeTypeId = (await app.inject({ url: '/api/v1/references/income-types', headers: ninon })).json()[0].id;
    const income = await app.inject({
      method: 'POST',
      url: '/api/v1/incomes',
      headers: ninon,
      payload: {
        name: 'Revenu fictif',
        userId: (await me(ninon)).id,
        incomeTypeId,
        billing: { amountCents: 100_000, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } },
      },
    });
    assert.equal(income.statusCode, 201, income.body);
    await app.mail?.idle();
  });
  after(async () => {
    await selfhost.close();
    await app.close();
  });

  /** Tout ce que ces routes peuvent modifier. */
  async function state(client: Pick<pg.PoolClient, 'query'> = app.db) {
    const { rows } = await client.query(
      `SELECT (SELECT json_agg(h.name ORDER BY h.id) FROM household h) AS households,
         (SELECT json_agg(json_build_array(u.id, u.household_id, u.display_name, u.username, u.role, u.disabled_at,
                                           u.password_hash, u.must_change_password) ORDER BY u.id)
            FROM app_user u) AS accounts,
         (SELECT json_agg(s.id ORDER BY s.id) FROM session s) AS sessions,
         (SELECT json_agg(t.id ORDER BY t.id) FROM api_token t) AS tokens,
         (SELECT json_agg(e.id ORDER BY e.id) FROM email_token e) AS links,
         (SELECT json_agg(c.id ORDER BY c.id) FROM category c) AS categories,
         (SELECT json_agg(m.id ORDER BY m.id) FROM payment_method m) AS methods,
         (SELECT json_agg(i.id ORDER BY i.id) FROM income_type i) AS types,
         (SELECT json_agg(r.id ORDER BY r.id) FROM recurring_entry r) AS entries`,
    );
    return rows[0];
  }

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

  /**
   * Lance les demandes l'une après l'autre pendant que `lock` tient ses verrous, applique `change`,
   * puis libère. `expected` : l'état laissé par `change`, avant que les demandes ne reprennent.
   */
  async function overlapping(requests: (() => PromiseLike<Reply>)[], change = 'SELECT 1', lock = ESPACE) {
    const locker = await app.db.connect();
    const pending: Promise<Reply>[] = [];
    let expected: unknown;
    try {
      await locker.query('BEGIN');
      await locker.query(lock);
      for (const request of requests) {
        pending.push(Promise.resolve(request()));
        await waitBlocked(pending.length);
      }
      await locker.query(change);
      expected = await state(locker);
      await locker.query('COMMIT');
    } catch (error) {
      await locker.query('ROLLBACK');
      await Promise.allSettled(pending);
      throw error;
    } finally {
      locker.release();
    }
    return { replies: await Promise.all(pending), expected };
  }

  /** « Maison » invite le compte de ninon ; rend le jeton du lien reçu. */
  async function inviteNinon(): Promise<string> {
    app.mailer.sent.length = 0;
    const invited = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: maison,
      payload: { access: 'invitation', email: 'ninon@exemple.test', displayName: 'Invité', role: 'admin' },
    });
    assert.equal(invited.statusCode, 202, invited.body);
    await app.mail?.idle();
    const match = new RegExp(`${PUBLIC_URL}/rejoindre\\?token=([^,\\s]+)`).exec(app.mailer.sent.at(-1)?.text ?? '');
    return decodeURIComponent(match?.[1] ?? '');
  }
  const join = (token: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/join', headers: ninon, payload: { token } });

  const refused = (reply: Reply | undefined, status: number, code: string) => {
    assert.equal(reply?.statusCode, status, reply?.body ?? '');
    assert.equal(reply?.json().code, code);
  };

  const closed = [
    { name: 'session fermée', sql: `DELETE FROM session WHERE user_id = ${NINON_ID}`, status: 401, code: 'unauthorized' },
    {
      name: 'session expirée pendant l’attente',
      sql: `UPDATE session SET expires_at = clock_timestamp() WHERE user_id = ${NINON_ID}`,
      status: 401,
      code: 'unauthorized',
    },
    { name: 'compte désactivé', sql: `UPDATE app_user SET disabled_at = now() WHERE ${NINON}`, status: 401, code: 'unauthorized' },
    {
      name: 'compte passé admin d’un autre espace',
      sql: MOVE,
      status: 403,
      code: 'forbidden',
    },
  ];
  const demoted = { name: 'rôle retiré', sql: `UPDATE app_user SET role = 'user' WHERE ${NINON}`, status: 403, code: 'forbidden' };

  describe('PATCH /users/:id', () => {
    for (const { name, sql, status, code } of [...closed, demoted]) {
      it(`${name} : ${status} ${code}, aucun membre modifié`, async () => {
        const { replies, expected } = await overlapping(
          [() => patchUser(ninon, maudId, { displayName: 'Écrasé', role: 'admin', disabled: true })],
          sql,
        );
        refused(replies[0], status, code);
        assert.deepEqual(await state(), expected);
      });
    }

    it('membre visé parti dans un autre espace : 404, il n’est pas modifié', async () => {
      const { replies, expected } = await overlapping(
        [() => patchUser(ninon, maudId, { role: 'admin' })],
        `UPDATE app_user SET household_id = ${MAISON} WHERE email = 'maud@exemple.test'`,
      );
      refused(replies[0], 404, 'not_found');
      assert.deepEqual(await state(), expected);
    });

    it('autre admin désactivé au même moment : 409 last_admin, l’espace garde un admin actif', async () => {
      const { replies, expected } = await overlapping(
        [async () => patchUser(ninon, (await me(ninon)).id, { role: 'user' })],
        'SELECT 1',
        "UPDATE app_user SET disabled_at = now() WHERE email = 'zoe@exemple.test'",
      );
      refused(replies[0], 409, 'last_admin');
      assert.deepEqual(await state(), expected);
    });

    it('sans changement gênant : la demande qui a attendu passe, une autre session fermée ne la bloque pas', async () => {
      const { replies } = await overlapping(
        [() => patchUser(ninon, maudId, { displayName: 'Maud B.', role: 'admin' })],
        `DELETE FROM session WHERE user_id = '${zoeId}'`,
      );
      assert.equal(replies[0]?.statusCode, 200, replies[0]?.body ?? '');
      assert.equal(replies[0]?.json().displayName, 'Maud B.');
      assert.equal(replies[0]?.json().role, 'admin');
    });

    it('un admin peut encore se désactiver lui-même : 200, ses accès sont fermés', async () => {
      assert.equal((await patchUser(ninon, (await me(ninon)).id, { disabled: true })).statusCode, 200);
      assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: ninon })).statusCode, 401);
    });
  });

  describe('DELETE /auth/me', () => {
    for (const deleteHousehold of [false, true]) {
      for (const { name, sql, status, code } of [...closed, ...(deleteHousehold ? [demoted] : [])]) {
        it(`${name}, deleteHousehold ${deleteHousehold} : ${status} ${code}, rien n’est supprimé`, async () => {
          const { replies, expected } = await overlapping([() => deleteMe(ninon, deleteHousehold)], sql);
          refused(replies[0], status, code);
          assert.deepEqual(await state(), expected);
        });
      }
    }

    it('mot de passe changé entre-temps : 422 invalid_password, rien n’est supprimé', async () => {
      const { replies, expected } = await overlapping(
        [() => deleteMe(ninon)],
        `UPDATE app_user SET password_hash = (SELECT password_hash FROM app_user WHERE email = 'maud@exemple.test') WHERE ${NINON}`,
      );
      assert.equal(replies[0]?.statusCode, 422, replies[0]?.body ?? '');
      assert.equal(replies[0]?.json().errors[0].code, 'invalid_password');
      assert.deepEqual(await state(), expected);
    });

    it('parti et ancien espace déjà supprimé : 403, pas de faux succès', async () => {
      const { replies, expected } = await overlapping(
        [() => deleteMe(ninon, true)],
        `${MOVE};
         DELETE FROM session WHERE user_id IN (SELECT u.id FROM app_user u JOIN household h ON h.id = u.household_id WHERE h.name = 'Appartement');
         DELETE FROM household WHERE name = 'Appartement'`,
      );
      refused(replies[0], 403, 'forbidden');
      assert.deepEqual(await state(), expected);
      assert.equal((await me(ninon)).role, 'admin');
    });

    it('devenu admin entre-temps : le rôle relu compte, 409 last_admin si l’autre admin n’est plus actif', async () => {
      assert.equal((await patchUser(zoe, (await me(ninon)).id, { role: 'user' })).statusCode, 200);
      const { replies, expected } = await overlapping(
        [() => deleteMe(ninon)],
        `UPDATE app_user SET role = 'admin' WHERE ${NINON}; UPDATE app_user SET role = 'user' WHERE id = '${zoeId}'`,
      );
      refused(replies[0], 409, 'last_admin');
      assert.deepEqual(await state(), expected);
    });

    it('autre admin désactivé au même moment : 409 last_admin, l’espace garde un admin actif', async () => {
      const { replies, expected } = await overlapping(
        [() => deleteMe(ninon)],
        'SELECT 1',
        "UPDATE app_user SET disabled_at = now() WHERE email = 'zoe@exemple.test'",
      );
      refused(replies[0], 409, 'last_admin');
      assert.deepEqual(await state(), expected);
    });

    it('l’auteur rejoint un autre espace juste avant : 403, l’espace quitté et ses membres restent', async () => {
      const token = await inviteNinon();
      const { replies } = await overlapping([
        () => join(token),
        () => deleteMe(ninon, true),
      ]);
      assert.equal(replies[0]?.statusCode, 200, replies[0]?.body ?? '');
      refused(replies[1], 403, 'forbidden');
      assert.equal((await app.inject({ url: '/api/v1/household', headers: ninon })).json().name, 'Maison');
      assert.equal((await app.inject({ url: '/api/v1/household', headers: zoe })).json().name, 'Appartement');
    });

    it('deux admins partent ensemble : le premier passe, le second reste (409 last_admin)', async () => {
      const { replies } = await overlapping([() => deleteMe(ninon), () => deleteMe(zoe)]);
      assert.equal(replies[0]?.statusCode, 204, replies[0]?.body ?? '');
      refused(replies[1], 409, 'last_admin');
      assert.equal((await me(zoe)).role, 'admin');
    });

    it('sans changement gênant : le départ qui a attendu passe, l’espace et les autres membres restent', async () => {
      const { replies } = await overlapping([() => deleteMe(ninon)]);
      assert.equal(replies[0]?.statusCode, 204, replies[0]?.body ?? '');
      const { rows } = await app.db.query('SELECT email FROM app_user ORDER BY email');
      assert.deepEqual(rows.map((row) => row.email), ['admin@exemple.test', 'maud@exemple.test', 'zoe@exemple.test']);
      assert.equal((await state()).entries, null, 'les revenus du compte partent avec lui');
    });

    it('suppression de l’espace demandée par son admin : elle passe, l’autre espace reste', async () => {
      const { replies } = await overlapping([() => deleteMe(ninon, true)]);
      assert.equal(replies[0]?.statusCode, 204, replies[0]?.body ?? '');
      assert.deepEqual((await state()).households, ['Maison']);
      assert.equal((await me(maison)).role, 'admin');
    });
  });

  describe('POST /household/purge', () => {
    for (const { name, sql, status, code } of [...closed, demoted]) {
      it(`${name} : ${status} ${code}, rien n’est effacé`, async () => {
        const { replies, expected } = await overlapping([() => purge(ninon)], sql);
        refused(replies[0], status, code);
        assert.deepEqual(await state(), expected);
      });
    }

    it('l’auteur rejoint un autre espace juste avant : 403, aucun des deux espaces n’est vidé', async () => {
      const token = await inviteNinon();
      const before = await state();
      const { replies } = await overlapping([() => join(token), () => purge(ninon)]);
      assert.equal(replies[0]?.statusCode, 200, replies[0]?.body ?? '');
      refused(replies[1], 403, 'forbidden');
      const left = await state();
      for (const list of ['households', 'categories', 'methods', 'types']) assert.deepEqual(left[list], before[list], list);
    });

    it('mot de passe changé entre-temps : 422 invalid_password, rien n’est effacé', async () => {
      const { replies, expected } = await overlapping(
        [() => purge(ninon)],
        `UPDATE app_user SET password_hash = (SELECT password_hash FROM app_user WHERE email = 'maud@exemple.test') WHERE ${NINON}`,
      );
      assert.equal(replies[0]?.statusCode, 422, replies[0]?.body ?? '');
      assert.equal(replies[0]?.json().errors[0].field, 'password');
      assert.equal(replies[0]?.json().errors[0].code, 'invalid_password');
      assert.deepEqual(await state(), expected);
    });

    it('espace renommé entre-temps : 422 confirmation_mismatch, rien n’est effacé', async () => {
      const { replies, expected } = await overlapping(
        [() => purge(ninon)],
        "UPDATE household SET name = 'Studio' WHERE name = 'Appartement'",
      );
      assert.equal(replies[0]?.statusCode, 422, replies[0]?.body ?? '');
      assert.equal(replies[0]?.json().errors[0].code, 'confirmation_mismatch');
      assert.deepEqual(await state(), expected);
    });

    it('sans changement gênant : la purge qui a attendu passe, comptes, accès et autre espace restent', async () => {
      const { replies, expected } = await overlapping([() => purge(ninon)]);
      assert.equal(replies[0]?.statusCode, 204, replies[0]?.body ?? '');
      const left = await state();
      const kept = expected as typeof left;
      for (const list of ['households', 'accounts', 'sessions', 'tokens', 'links']) assert.deepEqual(left[list], kept[list], list);
      assert.equal(left.entries, null);
      const categories = async (headers: Auth) =>
        (await app.inject({ url: '/api/v1/references/categories', headers })).json().length as number;
      assert.equal(await categories(ninon), 0);
      assert.ok((await categories(maison)) > 0, 'l’autre espace garde ses listes');
    });
  });

  describe('POST /users/:id/temporary-password', () => {
    /** Tient aussi le compte visé : sans le verrou de l'espace, la demande attendrait là. */
    const ESPACE_ET_MAUD = `${ESPACE}; SELECT id FROM app_user WHERE email = 'maud@exemple.test' FOR UPDATE`;

    for (const { name, sql, status, code } of [...closed, demoted]) {
      it(`${name} : ${status} ${code}, le membre garde son mot de passe et ses accès`, async () => {
        const { replies, expected } = await overlapping([() => temporaryPassword(ninon, maudId)], sql, ESPACE_ET_MAUD);
        refused(replies[0], status, code);
        assert.deepEqual(await state(), expected);
      });
    }

    it('membre visé parti dans un autre espace : 404, il garde son mot de passe et ses accès', async () => {
      const { replies, expected } = await overlapping(
        [() => temporaryPassword(ninon, maudId)],
        `UPDATE app_user SET household_id = ${MAISON} WHERE email = 'maud@exemple.test'`,
        ESPACE_ET_MAUD,
      );
      refused(replies[0], 404, 'not_found');
      assert.deepEqual(await state(), expected);
    });

    it('deux admins se réinitialisent l’un l’autre : le premier passe, le second est refusé (401)', async () => {
      const ninonId = (await me(ninon)).id;
      const { replies } = await overlapping(
        [() => temporaryPassword(ninon, zoeId), () => temporaryPassword(zoe, ninonId)],
        'SELECT 1',
        `${ESPACE}; SELECT id FROM app_user WHERE household_id = (SELECT id FROM household WHERE name = 'Appartement') FOR UPDATE`,
      );
      assert.equal(replies[0]?.statusCode, 200, replies[0]?.body ?? '');
      refused(replies[1], 401, 'unauthorized');
      assert.equal((await me(ninon)).role, 'admin', 'l’espace garde un admin connecté');
    });

    it('sans changement gênant : la demande qui a attendu passe, le membre se connecte avec ce mot de passe', async () => {
      const { replies } = await overlapping([() => temporaryPassword(ninon, maudId)], 'SELECT 1', ESPACE_ET_MAUD);
      assert.equal(replies[0]?.statusCode, 200, replies[0]?.body ?? '');
      const { rows } = await app.db.query('SELECT 1 FROM session WHERE user_id = $1', [maudId]);
      assert.equal(rows.length, 0, 'ses anciens accès sont fermés');
      const maud = await login(app, 'maud@exemple.test', replies[0]?.json().temporaryPassword);
      assert.equal((await me(maud)).mustChangePassword, true);
    });
  });

  it('jeton d’API en écriture : 403 token_forbidden sur les quatre actions, rien ne change', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/tokens',
      headers: ninon,
      payload: { name: 'Script fictif', scope: 'write' },
    });
    const byToken = { authorization: `Bearer ${created.json().token}` };
    const before = await state();
    refused(await deleteMe(byToken, true), 403, 'token_forbidden');
    refused(await patchUser(byToken, maudId, { role: 'admin' }), 403, 'token_forbidden');
    refused(await purge(byToken), 403, 'token_forbidden');
    refused(await temporaryPassword(byToken, maudId), 403, 'token_forbidden');
    assert.deepEqual(await state(), before);
  });
});
