import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { InviteOutcome } from '../src/routes/users.ts';
import { createUser, login, PASSWORD, setupAdmin, testApp, type Auth } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;
const NEW_PASSWORD = 'nouveau mot de passe';

describe('comptes du foyer : invitation, rôles, mot de passe', () => {
  let app: App;
  let admin: Auth;
  let adminId: string;
  let invites: InviteOutcome[];
  beforeEach(async () => {
    await app?.close();
    invites = [];
    app = await testApp({ onInvite: async (outcome) => void invites.push(outcome) });
    admin = await setupAdmin(app);
    adminId = (await app.inject({ url: '/api/v1/auth/me', headers: admin })).json().id;
  });
  after(() => app.close());

  const invite = (headers: Auth, payload: object) =>
    app.inject({ method: 'POST', url: '/api/v1/users', headers, payload });
  const patchUser = (headers: Auth, id: string, payload: object) =>
    app.inject({ method: 'PATCH', url: `/api/v1/users/${id}`, headers, payload });
  const me = (headers: Auth) => app.inject({ url: '/api/v1/auth/me', headers });
  const idOf = async (headers: Auth) => (await me(headers)).json().id as string;
  const camille = { access: 'invitation', email: 'camille@exemple.test', displayName: 'Camille', role: 'user' };

  it('invitation : 202, membre non validé sans mot de passe dans le foyer de l’admin', async () => {
    const response = await invite(admin, camille);
    assert.equal(response.statusCode, 202);
    assert.deepEqual(response.json(), { status: 'accepted' });
    const list = (await app.inject({ url: '/api/v1/users', headers: admin })).json();
    const invited = list.find((u: { pendingEmail: string }) => u.pendingEmail === 'camille@exemple.test');
    assert.deepEqual({ ...invited, id: undefined }, {
      id: undefined,
      username: null,
      email: null,
      emailVerified: false,
      pendingEmail: 'camille@exemple.test',
      displayName: 'Camille',
      role: 'user',
      disabled: false,
      passwordSet: false,
      mustChangePassword: false,
      locale: null,
    });
    const { rows } = await app.db.query("SELECT password_hash FROM app_user WHERE pending_email = 'camille@exemple.test'");
    assert.equal(rows[0].password_hash, null);
    assert.deepEqual(invites.map((o) => o.kind), ['created']);
  });

  it('invitation d’une adresse déjà prise dans un autre espace : même 202, le compte existant est invité à rejoindre', async () => {
    await setupAdmin(app, 'ailleurs@exemple.test', 'Autre foyer');
    const free = await invite(admin, camille);
    const taken = await invite(admin, { ...camille, email: 'AILLEURS@exemple.test' });
    assert.equal(taken.statusCode, free.statusCode);
    assert.equal(taken.body, free.body);
    assert.deepEqual(invites.map((o) => o.kind), ['created', 'join']);
    const { rows } = await app.db.query("SELECT count(*)::int AS n FROM app_user WHERE lower(email) = 'ailleurs@exemple.test'");
    assert.equal(rows[0].n, 1);
  });

  it('valide l’invitation (422) ; plus de mot de passe choisi par l’admin', async () => {
    for (const payload of [
      { ...camille, email: 'pas-une-adresse' },
      { ...camille, role: 'superadmin' },
      { ...camille, password: PASSWORD },
      { email: camille.email, role: 'user' },
    ]) {
      assert.equal((await invite(admin, payload)).statusCode, 422, JSON.stringify(payload));
    }
    const id = await idOf(await createUser(app, 'alex', admin));
    assert.equal((await patchUser(admin, id, { password: NEW_PASSWORD })).statusCode, 422);
  });

  it('un utilisateur reçoit un refus sur chaque route d’administration (403)', async () => {
    const user = await createUser(app, 'alex', admin);
    const commitment = await app.inject({
      method: 'POST',
      url: '/api/v1/commitments',
      headers: user,
      payload: { name: 'X', billing: { amountCents: 1, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } } },
    });
    const refused = [
      await invite(user, camille),
      await patchUser(user, await idOf(user), { role: 'admin' }),
      await patchUser(user, adminId, { disabled: true }),
      await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: user, payload: { monthlyLimitCents: 1 } }),
      await app.inject({ method: 'DELETE', url: `/api/v1/commitments/${commitment.json().id}`, headers: user }),
    ];
    assert.deepEqual(refused.map((r) => r.statusCode), [403, 403, 403, 403, 403]);
    assert.equal(invites.length, 0);
  });

  it('liste : comptes du foyer seulement ; complète pour l’admin, résumée pour un utilisateur', async () => {
    const user = await createUser(app, 'alex', admin);
    await setupAdmin(app, 'ailleurs@exemple.test', 'Autre foyer');
    const full = (await app.inject({ url: '/api/v1/users', headers: admin })).json();
    assert.deepEqual(full.map((u: { email: string }) => u.email), ['admin@exemple.test', 'alex@exemple.test']);
    const summary = (await app.inject({ url: '/api/v1/users', headers: user })).json();
    assert.equal(summary.length, 2);
    assert.deepEqual(Object.keys(summary[0]).sort(), ['displayName', 'id']);
  });

  it('modifie le nom et le rôle ; 404 pour un compte inconnu ; modification vide 422', async () => {
    const id = await idOf(await createUser(app, 'alex', admin));
    const updated = await patchUser(admin, id, { displayName: 'Alexandra', role: 'admin' });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().displayName, 'Alexandra');
    assert.equal(updated.json().role, 'admin');
    assert.equal((await patchUser(admin, '00000000-0000-4000-8000-000000000000', { role: 'user' })).statusCode, 404);
    assert.equal((await patchUser(admin, id, {})).statusCode, 422);
  });

  it('désactiver un compte révoque ses sessions et bloque la connexion ; réactiver la rouvre', async () => {
    const user = await createUser(app, 'alex', admin);
    const id = await idOf(user);
    assert.equal((await patchUser(admin, id, { disabled: true })).json().disabled, true);
    assert.equal((await me(user)).statusCode, 401);
    await assert.rejects(login(app, 'alex@exemple.test'), /401/);
    assert.equal((await patchUser(admin, id, { disabled: false })).json().disabled, false);
    await login(app, 'alex@exemple.test');
  });

  it('garde du dernier admin actif du foyer : ni rétrogradé ni désactivé (409)', async () => {
    // Un admin dans un autre foyer ne compte pas.
    await setupAdmin(app, 'ailleurs@exemple.test', 'Autre foyer');
    for (const payload of [{ role: 'user' }, { disabled: true }]) {
      const refused = await patchUser(admin, adminId, payload);
      assert.equal(refused.statusCode, 409, JSON.stringify(payload));
      assert.equal(refused.json().code, 'last_admin');
    }
  });

  it('avec un second admin actif, le premier peut être rétrogradé ; un admin désactivé ne compte pas', async () => {
    const second = await idOf(await createUser(app, 'alex', admin));
    await patchUser(admin, second, { role: 'admin' });
    await patchUser(admin, second, { disabled: true });
    assert.equal((await patchUser(admin, adminId, { role: 'user' })).statusCode, 409);
    await patchUser(admin, second, { disabled: false });
    assert.equal((await patchUser(admin, adminId, { role: 'user' })).statusCode, 200);
    assert.equal((await me(admin)).json().role, 'user');
  });

  it('une écriture dans un autre foyer ne retarde pas une modification de membre', async () => {
    const other = await setupAdmin(app, 'ailleurs@exemple.test', 'Autre foyer');
    const otherId = await idOf(other);
    const client = await app.db.connect();
    await client.query('BEGIN');
    await client.query('UPDATE app_user SET display_name = $2 WHERE id = $1', [adminId, 'Admin en cours']);
    const pending = patchUser(other, otherId, { displayName: 'Admin ailleurs' });
    try {
      const result = await Promise.race([pending, delay(1500, null)]);
      assert.equal(result?.statusCode, 200);
      assert.equal(result?.json().displayName, 'Admin ailleurs');
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pending;
    }
  });

  it('deux rétrogradations simultanées laissent un admin actif', async () => {
    const other = await createUser(app, 'alex', admin);
    const second = await idOf(other);
    await patchUser(admin, second, { role: 'admin' });
    const results = await Promise.all([
      patchUser(admin, second, { role: 'user' }),
      patchUser(other, adminId, { role: 'user' }),
    ]);
    const statuses = results.map((r) => r.statusCode).sort();
    assert.equal(statuses[0], 200);
    assert.ok([403, 409].includes(statuses[1] as number), String(statuses));
    const { rows } = await app.db.query("SELECT count(*)::int AS n FROM app_user WHERE role = 'admin' AND disabled_at IS NULL");
    assert.equal(rows[0].n, 1);
  });

  describe('PUT /auth/password', () => {
    const change = (headers: Auth, currentPassword: string, newPassword = NEW_PASSWORD) =>
      app.inject({ method: 'PUT', url: '/api/v1/auth/password', headers, payload: { currentPassword, newPassword } });

    it('change son mot de passe : 204, toutes ses sessions révoquées', async () => {
      const other = await login(app, 'admin@exemple.test');
      assert.equal((await change(admin, PASSWORD)).statusCode, 204);
      assert.equal((await me(admin)).statusCode, 401);
      assert.equal((await me(other)).statusCode, 401);
      await assert.rejects(login(app, 'admin@exemple.test'), /401/);
      await login(app, 'admin@exemple.test', NEW_PASSWORD);
    });

    it('mot de passe actuel faux : 422 sur currentPassword, la session reste ouverte', async () => {
      const response = await change(admin, 'mauvais mot de passe');
      assert.equal(response.statusCode, 422);
      assert.equal(response.json().code, 'invalid_current_password');
      assert.deepEqual(response.json().errors.map((e: { field: string }) => e.field), ['currentPassword']);
      assert.equal((await me(admin)).statusCode, 200);
    });

    it('nouveau mot de passe trop court : 422 sur newPassword ; sans session : 401', async () => {
      const response = await change(admin, PASSWORD, 'court');
      assert.deepEqual(response.json().errors.map((e: { field: string }) => e.field), ['newPassword']);
      const anonymous = await app.inject({
        method: 'PUT',
        url: '/api/v1/auth/password',
        payload: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      });
      assert.equal(anonymous.statusCode, 401);
    });
  });
});
