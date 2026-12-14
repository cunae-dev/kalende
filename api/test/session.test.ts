import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import type { SignupOutcome } from '../src/routes/session.ts';
import { createUser, login, PASSWORD, setupAdmin, signupBody, testApp, type Auth, problemBody } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;

describe('inscription et connexion par mail', () => {
  let app: App;
  let outcomes: SignupOutcome[];
  beforeEach(async () => {
    await app?.close();
    outcomes = [];
    app = await testApp({ onSignup: async (outcome) => void outcomes.push(outcome) });
  });
  after(() => app.close());

  const signup = (payload: object) => app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload });
  const tryLogin = (email: string, password: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: email, password } });
  const verify = (email: string) =>
    app.db.query(
      'UPDATE app_user SET email_verified_at = now(), signup_pending = false WHERE lower(email) = lower($1)',
      [email],
    );

  it('/meta indique le mode et si l’inscription est ouverte ; pas de premier lancement sur le service', async () => {
    assert.deepEqual((await app.inject('/api/v1/meta')).json(), {
      name: 'kalende',
      version: '1.1.0',
      mode: 'multi',
      signupOpen: true,
      setupRequired: false,
      mailEnabled: true,
      iconLibrary: false,
      demo: null,
    });
    const closed = await testApp({ signupOpen: false });
    try {
      assert.equal((await closed.inject('/api/v1/meta')).json().signupOpen, false);
      const refused = await closed.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: signupBody });
      assert.equal(refused.statusCode, 403);
      assert.equal(refused.json().code, 'signup_closed');
    } finally {
      await closed.close();
    }
    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/setup',
      payload: { ...signupBody, email: 'x@exemple.test', code: 'peu importe', username: 'admin' },
    });
    assert.equal(setup.statusCode, 409);
    assert.equal(setup.json().code, 'setup_unavailable');
  });

  it('inscription : 202, foyer et compte admin non validé créés', async () => {
    const response = await signup(signupBody);
    assert.equal(response.statusCode, 202);
    assert.deepEqual(response.json(), { status: 'accepted' });
    const { rows } = await app.db.query(
      `SELECT u.email, u.role, u.display_name, u.email_verified_at, h.name, h.currency, h.timezone
       FROM app_user u JOIN household h ON h.id = u.household_id`,
    );
    assert.deepEqual(rows, [
      {
        email: 'admin@exemple.test',
        role: 'admin',
        display_name: 'Admin',
        email_verified_at: null,
        name: 'Maison',
        currency: 'EUR',
        timezone: 'Europe/Paris',
      },
    ]);
    assert.deepEqual(outcomes.map((o) => o.kind), ['created']);
  });

  it('pas d’énumération : même réponse pour une adresse libre, en attente ou validée', async () => {
    const first = await signup(signupBody);
    const pending = await signup({ ...signupBody, displayName: 'Autre', householdName: 'Autre foyer' });
    await verify(signupBody.email);
    const taken = await signup({ ...signupBody, email: 'ADMIN@exemple.test' });
    for (const response of [pending, taken]) {
      assert.equal(response.statusCode, first.statusCode);
      assert.equal(response.body, first.body);
    }
    assert.deepEqual(outcomes.map((o) => o.kind), ['created', 'pending', 'exists']);
    const { rows } = await app.db.query('SELECT count(*)::int AS users FROM app_user');
    assert.equal(rows[0].users, 1);
  });

  it('inscription en attente : remplacée par la nouvelle (mot de passe, noms)', async () => {
    await signup(signupBody);
    await signup({ ...signupBody, password: 'un autre mot de passe', displayName: 'Camille', householdName: 'Chez Camille' });
    await verify(signupBody.email);
    assert.equal((await tryLogin(signupBody.email, PASSWORD)).statusCode, 401);
    const response = await tryLogin(signupBody.email, 'un autre mot de passe');
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().user.displayName, 'Camille');
    const { rows } = await app.db.query('SELECT name FROM household');
    assert.deepEqual(rows, [{ name: 'Chez Camille' }]);
  });

  it('compte validé : une nouvelle inscription ne change rien', async () => {
    await setupAdmin(app);
    await signup({ ...signupBody, password: 'un autre mot de passe' });
    assert.equal((await tryLogin(signupBody.email, PASSWORD)).statusCode, 201);
    assert.equal((await tryLogin(signupBody.email, 'un autre mot de passe')).statusCode, 401);
  });

  it('valide les entrées (422)', async () => {
    const cases: [object, string][] = [
      [{ ...signupBody, password: 'court' }, 'validation_failed'],
      [{ ...signupBody, email: 'pas-une-adresse' }, 'validation_failed'],
      [{ ...signupBody, extra: 1 }, 'validation_failed'],
      [{ ...signupBody, currency: 'JPY' }, 'unsupported_currency'],
      [{ ...signupBody, timezone: 'Mars/Olympus' }, 'validation_failed'],
    ];
    for (const [payload, code] of cases) {
      const response = await signup(payload);
      assert.equal(response.statusCode, 422, JSON.stringify(payload));
      assert.equal(response.json().code, code);
    }
    assert.equal(outcomes.length, 0);
  });

  it('adresse : espaces autour retirés, casse ignorée à la connexion', async () => {
    await signup({ ...signupBody, email: '  Admin@Exemple.test ' });
    await verify('admin@exemple.test');
    const response = await tryLogin(' ADMIN@exemple.TEST ', PASSWORD);
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().user.email, 'Admin@Exemple.test');
  });

  it('connexion avant validation : 403 email_not_verified si le mot de passe est juste, 401 sinon', async () => {
    await signup(signupBody);
    const refused = await tryLogin(signupBody.email, PASSWORD);
    assert.equal(refused.statusCode, 403);
    assert.equal(refused.json().code, 'email_not_verified');
    assert.equal((await tryLogin(signupBody.email, 'mauvais mot de passe')).statusCode, 401);
  });

  it('même 401 pour adresse inconnue, mot de passe faux, compte désactivé, membre invité sans mot de passe', async () => {
    const admin = await setupAdmin(app);
    await createUser(app, 'alex', admin);
    await app.db.query("UPDATE app_user SET disabled_at = now() WHERE email = 'alex@exemple.test'");
    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: admin,
      payload: { access: 'invitation', email: 'invite@exemple.test', displayName: 'Invité', role: 'user' },
    });
    const responses = [
      await tryLogin('personne@exemple.test', PASSWORD),
      await tryLogin(signupBody.email, 'mauvais mot de passe'),
      await tryLogin('alex@exemple.test', PASSWORD),
      await tryLogin('invite@exemple.test', PASSWORD),
    ];
    assert.deepEqual(responses.map((r) => r.statusCode), [401, 401, 401, 401]);
    assert.ok(responses.every((r) => problemBody(r.body) === problemBody(responses[0]?.body ?? '')));
  });

  it('compte migré sans adresse : ne peut pas se connecter', async () => {
    const admin = await setupAdmin(app);
    void admin;
    await app.db.query("UPDATE app_user SET email = NULL, username = 'ancien'");
    assert.equal((await tryLogin('ancien', PASSWORD)).statusCode, 401);
    assert.equal((await tryLogin(signupBody.email, PASSWORD)).statusCode, 401);
  });

  it('session : /auth/me donne l’adresse, déconnexion révoque, jeton inconnu ou expiré 401', async () => {
    const headers: Auth = await setupAdmin(app);
    const me: Record<string, unknown> = (await app.inject({ url: '/api/v1/auth/me', headers })).json();
    assert.deepEqual(
      { ...me, id: undefined },
      {
        id: undefined,
        username: null,
        email: 'admin@exemple.test',
        emailVerified: true,
        pendingEmail: null,
        displayName: 'Admin',
        role: 'admin',
        disabled: false,
        passwordSet: true,
        mustChangePassword: false,
        locale: null,
      },
    );
    const other = await login(app, signupBody.email);
    await app.db.query("UPDATE session SET expires_at = now() - interval '1 second' WHERE token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [
      other.authorization.slice(7),
    ]);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: other })).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers })).statusCode, 204);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers })).statusCode, 401);
    assert.equal((await app.inject('/api/v1/auth/me')).statusCode, 401);
  });

  it('empreinte scrypt seule en base', async () => {
    await signup(signupBody);
    const { rows } = await app.db.query('SELECT password_hash FROM app_user');
    assert.match(rows[0].password_hash, /^scrypt\$32768\$8\$3\$/);
  });

  it('limite les essais d’inscription et de connexion par client (429)', async () => {
    const limited = await testApp({ loginRateLimit: { max: 2, timeWindow: '1 minute' } });
    try {
      const statuses = [];
      for (let i = 0; i < 3; i += 1) {
        statuses.push((await limited.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: {} })).statusCode);
      }
      for (let i = 0; i < 3; i += 1) {
        statuses.push(
          (await limited.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: 'a@b.test', password: 'x' } }))
            .statusCode,
        );
      }
      assert.deepEqual(statuses, [422, 422, 429, 401, 401, 429]);
    } finally {
      await limited.close();
    }
  });
});
