// Installation chez soi (#59, #60) : premier lancement, pseudo, mot de passe provisoire.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AppOptions } from '../src/app.ts';
import { assertSignupAllowed, parseMode } from '../src/mode.ts';
import { parseSetupCode } from '../src/secrets.ts';
import { DEFAULT_CATEGORIES, DEFAULT_INCOME_TYPES } from '../src/defaults.ts';
import { PASSWORD, testApp, type Auth, problemBody } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;

const CODE = 'abcd-efgh-jkmn-pqrs';
const NEW_PASSWORD = 'un tout nouveau mot de passe';
const setupBody = {
  code: CODE,
  username: 'Ninon',
  password: PASSWORD,
  displayName: 'Ninon',
  householdName: 'Maison',
  currency: 'EUR',
  timezone: 'Europe/Paris',
};

const selfhost = (options: Partial<AppOptions> = {}) =>
  testApp({ mode: 'standalone', signupOpen: false, setupCode: CODE, mail: null, ...options });
const post = (app: App, url: string, payload: object, headers: Partial<Auth> = {}) =>
  app.inject({ method: 'POST', url: `/api/v1${url}`, payload, headers });
const patch = (app: App, url: string, payload: object, headers: Auth) =>
  app.inject({ method: 'PATCH', url: `/api/v1${url}`, payload, headers });
const get = (app: App, url: string, headers: Partial<Auth> = {}) => app.inject({ url: `/api/v1${url}`, headers });
const tryLogin = (app: App, identifier: string, password = PASSWORD) =>
  post(app, '/auth/login', { identifier, password });
const bearer = (response: { json(): { token: string } }): Auth => ({ authorization: `Bearer ${response.json().token}` });
const install = async (app: App, body: object = setupBody) => bearer(await post(app, '/setup', body));
const member = (app: App, admin: Auth, username: string, extra: object = {}) =>
  post(app, '/users', { access: 'temporary_password', username, displayName: username, role: 'user', ...extra }, admin);
const linkToken = (text: string, path: string) =>
  decodeURIComponent(new RegExp(`${path}\\?token=([^,\\s]+)`).exec(text)?.[1] as string);

describe('réglages de démarrage', () => {
  it('KALENDE_MODE : selfhost par défaut, valeurs inconnues refusées', () => {
    for (const value of [undefined, '', ' selfhost ']) assert.equal(parseMode(value), 'standalone');
    assert.equal(parseMode('multi'), 'multi');
    assert.throws(() => parseMode('saas'), /KALENDE_MODE/);
  });

  it('KALENDE_SIGNUP=open refusé en selfhost', () => {
    assert.throws(() => assertSignupAllowed('standalone', true), /KALENDE_SIGNUP/);
    assert.doesNotThrow(() => assertSignupAllowed('standalone', false));
    assert.doesNotThrow(() => assertSignupAllowed('multi', true));
  });

  it('KALENDE_SETUP_CODE : facultative, 16 caractères au moins', () => {
    assert.equal(parseSetupCode(''), undefined);
    assert.equal(parseSetupCode(' un-code-assez-long-123 '), 'un-code-assez-long-123');
    assert.throws(() => parseSetupCode('abcd-efgh-ijkl'), /trop court/);
  });
});

describe('premier lancement chez soi (#59)', () => {
  it('installation vide, sans mail : code faux refusé, puis compte admin, foyer et session', async () => {
    const app = await selfhost();
    try {
      assert.deepEqual((await get(app, '/meta')).json(), {
        name: 'kalende',
        version: '1.0.0',
        mode: 'standalone',
        signupOpen: false,
        setupRequired: true,
        mailEnabled: false,
        iconLibrary: false,
        demo: null,
      });
      const wrong = await post(app, '/setup', { ...setupBody, code: 'abcd-efgh-jkmn-pqrt' });
      assert.equal(wrong.statusCode, 403);
      assert.equal(wrong.json().code, 'invalid_setup_code');
      assert.equal((await app.db.query('SELECT 1 FROM household')).rows.length, 0);
      // Tirets, espaces et casse ignorés.
      const done = await post(app, '/setup', { ...setupBody, code: ' ABCDEFGH jkmn-pqrs ' });
      assert.equal(done.statusCode, 201, done.body);
      assert.equal(done.json().user.username, 'Ninon');
      assert.equal(done.json().user.role, 'admin');
      assert.equal(done.json().user.email, null);
      const categories = await get(app, '/references/categories', bearer(done));
      assert.ok(categories.json().length > 0, 'références préremplies');
      assert.equal((await get(app, '/meta')).json().setupRequired, false);
      for (const code of [CODE, 'faux']) {
        const again = await post(app, '/setup', { ...setupBody, code, username: 'autre' });
        assert.equal(again.statusCode, 409);
        assert.equal(again.json().code, 'setup_unavailable');
      }
      assert.equal((await post(app, '/auth/signup', { email: 'a@b.test', password: PASSWORD, displayName: 'A', householdName: 'A', currency: 'EUR', timezone: 'Europe/Paris' })).json().code, 'signup_closed');
    } finally {
      await app.close();
    }
  });

  it('deux demandes en même temps : une seule réussit', async () => {
    const app = await selfhost();
    try {
      const responses = await Promise.all(
        ['un', 'deux', 'trois'].map((name) => post(app, '/setup', { ...setupBody, username: `admin-${name}` })),
      );
      assert.deepEqual(responses.map((r) => r.statusCode).sort(), [201, 409, 409]);
      const { rows } = await app.db.query('SELECT (SELECT count(*)::int FROM app_user) AS users, (SELECT count(*)::int FROM household) AS households');
      assert.deepEqual(rows, [{ users: 1, households: 1 }]);
    } finally {
      await app.close();
    }
  });

  it('adresse saisie sans SMTP : gardée sans confirmation, aucun mail', async () => {
    const app = await selfhost();
    try {
      const done = await post(app, '/setup', { ...setupBody, email: 'ninon@exemple.test' });
      assert.equal(done.statusCode, 201);
      const { user } = done.json();
      assert.deepEqual([user.email, user.emailVerified, user.pendingEmail], ['ninon@exemple.test', false, null]);
      assert.equal(app.mailer.sent.length, 0);
      assert.equal((await app.db.query('SELECT 1 FROM email_token')).rows.length, 0);
    } finally {
      await app.close();
    }
  });

  it('premier lancement avec SMTP mais sans adresse : aucun mail', async () => {
    const app = await testApp({ mode: 'standalone', signupOpen: false, setupCode: CODE });
    try {
      assert.equal((await post(app, '/setup', setupBody)).statusCode, 201);
      await app.mail?.idle();
      assert.equal(app.mailer.sent.length, 0);
    } finally {
      await app.close();
    }
  });

  it('sans code connu du serveur, tout est refusé ; essais limités par client', async () => {
    const app = await selfhost({ setupCode: undefined, loginRateLimit: { max: 2, timeWindow: '1 minute' } });
    try {
      const statuses = [];
      for (let i = 0; i < 3; i += 1) statuses.push((await post(app, '/setup', setupBody)).statusCode);
      assert.deepEqual(statuses, [403, 403, 429]);
    } finally {
      await app.close();
    }
  });
});

describe('chez soi sans SMTP : pseudo et mot de passe provisoire (#60)', () => {
  let app: App;
  let admin: Auth;
  before(async () => {
    app = await selfhost();
    admin = await install(app, { ...setupBody, email: 'ninon@exemple.test' });
  });
  after(() => app.close());

  it('connexion par pseudo, casse et espaces ignorés ; l’adresse est refusée', async () => {
    assert.equal((await tryLogin(app, ' NINON ')).statusCode, 201);
    await app.db.query('UPDATE app_user SET email_verified_at = now()');
    const byEmail = await tryLogin(app, 'ninon@exemple.test');
    assert.equal(byEmail.statusCode, 401);
    assert.equal(byEmail.json().code, 'invalid_credentials');
    assert.equal(problemBody(byEmail.body), problemBody((await tryLogin(app, 'personne')).body));
  });

  it('l’ancien champ email n’est plus accepté', async () => {
    assert.equal((await post(app, '/auth/login', { email: 'ninon@exemple.test', password: PASSWORD })).statusCode, 422);
  });

  it('pas de mot de passe oublié ni d’invitation sans mail', async () => {
    const forgot = await post(app, '/auth/password/forgot', { identifier: 'ninon' });
    assert.equal(forgot.statusCode, 409);
    assert.equal(forgot.json().code, 'mail_disabled');
    const invite = await post(app, '/users', { access: 'invitation', email: 'x@exemple.test', displayName: 'X', role: 'user' }, admin);
    assert.equal(invite.json().code, 'mail_disabled');
    assert.deepEqual((await get(app, '/household', admin)).json().memberAccess, ['temporary_password']);
  });

  it('membre avec mot de passe provisoire : affiché une fois, à remplacer avant tout', async () => {
    const created = await member(app, admin, 'camille');
    assert.equal(created.statusCode, 201, created.body);
    const { temporaryPassword, user } = created.json();
    assert.match(temporaryPassword, /^[0-9a-z]{4}(-[0-9a-z]{4}){3}$/);
    assert.equal(user.mustChangePassword, true);
    const stored = await app.db.query("SELECT password_hash FROM app_user WHERE username = 'camille'");
    assert.ok(!stored.rows[0].password_hash.includes(temporaryPassword));

    const session = bearer(await tryLogin(app, 'camille', temporaryPassword));
    assert.equal((await get(app, '/auth/me', session)).statusCode, 200);
    for (const url of ['/household', '/commitments', '/users']) {
      const blocked = await get(app, url, session);
      assert.equal(blocked.statusCode, 403, url);
      assert.equal(blocked.json().code, 'password_change_required');
    }
    assert.equal((await patch(app, '/auth/me', { displayName: 'X' }, session)).json().code, 'password_change_required');
    const change = (currentPassword: string, newPassword: string) =>
      app.inject({ method: 'PUT', url: '/api/v1/auth/password', headers: session, payload: { currentPassword, newPassword } });
    assert.equal((await change(temporaryPassword, temporaryPassword)).statusCode, 422);
    assert.equal((await change(temporaryPassword, NEW_PASSWORD)).statusCode, 204);
    const after = await tryLogin(app, 'camille', NEW_PASSWORD);
    assert.equal(after.json().user.mustChangePassword, false);
    assert.equal((await get(app, '/commitments', bearer(after))).statusCode, 200);
    assert.equal((await member(app, bearer(after), 'intrus')).statusCode, 403);
    assert.equal((await get(app, '/household', bearer(after))).json().memberAccess, undefined);
  });

  it('membre avec adresse sans SMTP : gardée sans confirmation, aucun mail ni lien (#72)', async () => {
    const created = await member(app, admin, 'alix', { email: 'alix@exemple.test' });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().user.emailVerified, false);
    assert.equal(app.mailer.sent.length, 0);
    assert.equal((await app.db.query('SELECT 1 FROM email_token')).rows.length, 0);
  });

  it('pseudo ou adresse déjà pris : 409 ; pseudo refusé s’il porte un @', async () => {
    assert.equal((await member(app, admin, 'ninon')).json().code, 'username_taken');
    assert.equal((await member(app, admin, 'neuf', { email: 'NINON@exemple.test' })).json().code, 'email_taken');
    assert.equal((await member(app, admin, 'a@b.test')).statusCode, 422);
  });

  it('nouveau mot de passe provisoire : sessions fermées ; pas sur soi ni hors du foyer', async () => {
    const created = await member(app, admin, 'dominique');
    const { id } = created.json().user;
    const session = bearer(await tryLogin(app, 'dominique', created.json().temporaryPassword));
    const reset = await post(app, `/users/${id}/temporary-password`, {}, admin);
    assert.equal(reset.statusCode, 200, reset.body);
    assert.equal((await get(app, '/auth/me', session)).statusCode, 401);
    assert.equal((await tryLogin(app, 'dominique', created.json().temporaryPassword)).statusCode, 401);
    assert.equal((await tryLogin(app, 'dominique', reset.json().temporaryPassword)).statusCode, 201);
    const me = (await get(app, '/auth/me', admin)).json().id;
    assert.equal((await post(app, `/users/${me}/temporary-password`, {}, admin)).json().code, 'own_account');
    // Second foyer (base venue de la 0.3) : comme un compte inconnu.
    const other = await app.db.query(
      `WITH h AS (INSERT INTO household (name, currency, timezone) VALUES ('Autre', 'EUR', 'Europe/Paris') RETURNING id)
       INSERT INTO app_user (household_id, username, display_name, password_hash, role)
       SELECT id, 'voisin', 'Voisin', 'x', 'admin' FROM h RETURNING id`,
    );
    assert.equal((await post(app, `/users/${other.rows[0].id}/temporary-password`, {}, admin)).statusCode, 404);
  });

  it('mon compte : pseudo et adresse avec le mot de passe actuel ; l’adresse est enregistrée telle quelle', async () => {
    const wrong = await patch(app, '/auth/me', { username: 'nouveau' }, admin);
    assert.equal(wrong.statusCode, 422);
    assert.deepEqual(wrong.json().errors.map((e: { field: string }) => e.field), ['currentPassword']);
    assert.equal((await patch(app, '/auth/me', { username: 'camille', currentPassword: PASSWORD }, admin)).json().code, 'username_taken');
    const renamed = await patch(app, '/auth/me', { username: 'ninon.r', email: 'neuf@exemple.test', currentPassword: PASSWORD }, admin);
    assert.equal(renamed.statusCode, 200, renamed.body);
    assert.deepEqual(
      [renamed.json().username, renamed.json().email, renamed.json().emailVerified, renamed.json().pendingEmail],
      ['ninon.r', 'neuf@exemple.test', false, null],
    );
    assert.equal((await patch(app, '/auth/me', { displayName: 'Paul' }, admin)).statusCode, 200);
    const removed = await patch(app, '/auth/me', { email: null, currentPassword: PASSWORD }, admin);
    assert.equal(removed.json().email, null);
    assert.equal((await post(app, '/auth/email/verification', {}, admin)).json().code, 'mail_disabled');
  });

  it('l’admin change le pseudo d’un membre', async () => {
    const created = await member(app, admin, 'eden');
    const renamed = await patch(app, `/users/${created.json().user.id}`, { username: 'eden2' }, admin);
    assert.equal(renamed.json().username, 'eden2');
    assert.equal((await patch(app, `/users/${created.json().user.id}`, { username: 'camille' }, admin)).json().code, 'username_taken');
  });
});

describe('chez soi avec SMTP', () => {
  let app: App;
  let admin: Auth;
  before(async () => {
    app = await testApp({ mode: 'standalone', signupOpen: false, setupCode: CODE });
    admin = await install(app, { ...setupBody, email: 'ninon@exemple.test' });
  });
  after(() => app.close());

  const sent = async () => {
    await app.mail?.idle();
    return app.mailer.sent;
  };

  it('premier foyer : catégories et types de revenu préremplis, aucun moyen de paiement', async () => {
    const { rows } = await app.db.query(
      `SELECT (SELECT count(*)::int FROM category) AS categories,
              (SELECT count(*)::int FROM income_type) AS incomes,
              (SELECT count(*)::int FROM payment_method) AS methods`,
    );
    assert.deepEqual(rows[0], {
      categories: DEFAULT_CATEGORIES.length,
      incomes: DEFAULT_INCOME_TYPES.length,
      methods: 0,
    });
  });

  it('adresse saisie au premier lancement : lien parti tout de suite, connexion une fois confirmée', async () => {
    const [mail, ...others] = await sent();
    assert.equal(others.length, 0);
    assert.equal(mail?.to, 'ninon@exemple.test');
    assert.equal(mail?.subject, 'Confirmez votre adresse');
    const me = (await get(app, '/auth/me', admin)).json();
    assert.deepEqual([me.email, me.emailVerified], ['ninon@exemple.test', false]);
    assert.equal((await tryLogin(app, 'ninon@exemple.test')).statusCode, 401);
    assert.equal((await tryLogin(app, 'ninon')).statusCode, 201);
    const verified = await post(app, '/auth/verify', { token: linkToken(mail?.text ?? '', 'valider') });
    assert.equal(verified.statusCode, 204);
    assert.equal(verified.body, '');
    assert.equal((await tryLogin(app, 'ninon@exemple.test')).statusCode, 201);
    assert.equal((await post(app, '/auth/email/verification', {}, admin)).json().code, 'already_verified');
    assert.deepEqual((await get(app, '/household', admin)).json().memberAccess, ['temporary_password', 'invitation']);
  });

  it('lien non suivi : on peut en redemander un', async () => {
    await app.db.query("UPDATE app_user SET email_verified_at = NULL WHERE username = 'Ninon'");
    const before = (await sent()).length;
    assert.equal((await post(app, '/auth/email/verification', {}, admin)).statusCode, 202);
    const mails = await sent();
    assert.equal(mails.length, before + 1);
    const token = linkToken(mails.at(-1)?.text ?? '', 'valider');
    assert.equal((await post(app, '/auth/verify', { token })).statusCode, 204);
  });

  it('membre créé avec mot de passe provisoire et adresse : lien parti tout de suite (#72)', async () => {
    const before = (await sent()).length;
    const created = await member(app, admin, 'dominique', { email: 'dominique@exemple.test' });
    assert.equal(created.statusCode, 201, created.body);
    const { user, temporaryPassword } = created.json();
    // Réponse inchangée : l'adresse reste non confirmée tant que le lien n'est pas suivi.
    assert.deepEqual(Object.keys(created.json()).sort(), ['temporaryPassword', 'user']);
    assert.deepEqual([user.email, user.emailVerified, user.pendingEmail], ['dominique@exemple.test', false, null]);
    const mails = await sent();
    assert.equal(mails.length, before + 1);
    const mail = mails.at(-1);
    assert.deepEqual([mail?.to, mail?.subject], ['dominique@exemple.test', 'Confirmez votre adresse']);
    assert.ok(!mail?.text.includes(temporaryPassword), 'le mot de passe provisoire ne part pas par mail');
    assert.equal((await tryLogin(app, 'dominique@exemple.test', temporaryPassword)).statusCode, 401);
    assert.equal((await post(app, '/auth/verify', { token: linkToken(mail?.text ?? '', 'valider') })).statusCode, 204);
    const session = await tryLogin(app, 'dominique@exemple.test', temporaryPassword);
    assert.equal(session.statusCode, 201, session.body);
    assert.equal(session.json().user.mustChangePassword, true);
  });

  it('membre sans adresse, ou création refusée : aucun mail (#72)', async () => {
    const before = (await sent()).length;
    assert.equal((await member(app, admin, 'sans-adresse')).statusCode, 201);
    assert.equal((await member(app, admin, 'double', { email: 'ninon@exemple.test' })).json().code, 'email_taken');
    assert.equal((await sent()).length, before);
  });

  it('invitation : pseudo aléatoire, adresse vérifiée à l’acceptation ; mot de passe oublié par pseudo', async () => {
    const invited = await post(app, '/users', { access: 'invitation', email: 'camille@exemple.test', displayName: 'Camille', role: 'user' }, admin);
    assert.equal(invited.statusCode, 202);
    const mail = (await sent()).at(-1);
    const token = linkToken(mail?.text ?? '', 'reinitialiser');
    assert.equal((await post(app, '/auth/password/reset', { token, newPassword: NEW_PASSWORD })).statusCode, 204);
    const session = await tryLogin(app, 'camille@exemple.test', NEW_PASSWORD);
    assert.equal(session.statusCode, 201, session.body);
    assert.match(session.json().user.username, /^membre-[0-9a-z]{8}$/);
    assert.equal(session.json().user.emailVerified, true);
    const before = (await sent()).length;
    assert.equal((await post(app, '/auth/password/forgot', { identifier: session.json().user.username })).statusCode, 202);
    assert.equal((await sent()).length, before + 1);
    assert.equal(app.mailer.sent.at(-1)?.to, 'camille@exemple.test');
  });

});
