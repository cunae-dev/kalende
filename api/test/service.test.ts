// Service (app.kalende.fr) : adresse mail seule, aucun pseudo, invitations muettes (#59, #60).
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { hashPassword } from '../src/auth.ts';
import { purge } from '../src/purge.ts';
import { createUser, PASSWORD, setupAdmin, signupBody, testApp, type Auth } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;
const NEW_PASSWORD = 'un tout nouveau mot de passe';

const post = (app: App, url: string, payload: object, headers: Partial<Auth> = {}) =>
  app.inject({ method: 'POST', url: `/api/v1${url}`, payload, headers });
const patch = (app: App, url: string, payload: object, headers: Auth) =>
  app.inject({ method: 'PATCH', url: `/api/v1${url}`, payload, headers });
const get = (app: App, url: string, headers: Auth) => app.inject({ url: `/api/v1${url}`, headers });
const tryLogin = (app: App, identifier: string, password = PASSWORD) =>
  post(app, '/auth/login', { identifier, password });
const linkToken = (text: string, path: string) =>
  decodeURIComponent(new RegExp(`${path}\\?token=([^,\\s]+)`).exec(text)?.[1] as string);

describe('service sans SMTP : les comptes existants se connectent par leur adresse', () => {
  it('adresse acceptée, pseudo refusé et jamais montré ; inscription, oubli et invitation indisponibles', async () => {
    const app = await testApp({ signupOpen: false, mail: null });
    try {
      await app.db.query(
        `WITH h AS (INSERT INTO household (name, currency, timezone) VALUES ('Maison', 'EUR', 'Europe/Paris') RETURNING id)
         INSERT INTO app_user (household_id, username, email, email_verified_at, display_name, password_hash, role)
         SELECT id, 'ninon', 'ninon@exemple.test', now(), 'Ninon', $1, 'admin' FROM h`,
        [await hashPassword(PASSWORD)],
      );
      const response = await tryLogin(app, ' Ninon@Exemple.test ');
      assert.equal(response.statusCode, 201, response.body);
      assert.equal(response.json().user.username, null);
      assert.equal((await tryLogin(app, 'ninon')).statusCode, 401);
      const auth = { authorization: `Bearer ${response.json().token}` };
      assert.equal((await post(app, '/auth/password/forgot', { identifier: 'ninon@exemple.test' })).json().code, 'mail_disabled');
      assert.equal((await post(app, '/auth/signup', signupBody)).json().code, 'signup_closed');
      assert.deepEqual((await get(app, '/household', auth)).json().memberAccess, []);
      assert.equal((await post(app, '/users', { access: 'invitation', email: 'x@exemple.test', displayName: 'X', role: 'user' }, auth)).json().code, 'mail_disabled');
      // Changer d'identifiant sans pouvoir le confirmer ferait perdre le compte.
      const change = await patch(app, '/auth/me', { email: 'autre@exemple.test', currentPassword: PASSWORD }, auth);
      assert.equal(change.json().code, 'mail_disabled');
      assert.equal((await tryLogin(app, 'ninon@exemple.test')).statusCode, 201);
    } finally {
      await app.close();
    }
  });
});

describe('service : comptes, membres et adresses', () => {
  let app: App;
  let admin: Auth;
  beforeEach(async () => {
    await app?.close();
    app = await testApp();
    admin = await setupAdmin(app);
    await app.mail?.idle();
    app.mailer.sent.length = 0;
  });
  after(() => app.close());

  const sent = async () => {
    await app.mail?.idle();
    return app.mailer.sent;
  };
  const invite = (email: string, role = 'user', headers = admin) =>
    post(app, '/users', { access: 'invitation', email, displayName: 'Camille', role }, headers);
  const members = async (headers = admin) => (await get(app, '/users', headers)).json();

  it('aucun pseudo ni mot de passe provisoire', async () => {
    const withUsername = await post(app, '/users', { access: 'invitation', email: 'a@exemple.test', username: 'aaa', displayName: 'A', role: 'user' }, admin);
    assert.equal(withUsername.statusCode, 422);
    assert.equal((await post(app, '/users', { access: 'invitation', displayName: 'A', role: 'user' }, admin)).statusCode, 422);
    assert.equal((await post(app, '/users', { access: 'temporary_password', displayName: 'A', role: 'user' }, admin)).statusCode, 422);
    const temporary = await post(app, '/users', { access: 'temporary_password', username: 'camille', displayName: 'C', role: 'user' }, admin);
    assert.equal(temporary.statusCode, 403);
    assert.equal(temporary.json().code, 'multi_mode');
    const user = await createUser(app, 'alex', admin);
    const id = (await get(app, '/auth/me', user)).json().id;
    assert.equal((await post(app, `/users/${id}/temporary-password`, {}, admin)).json().code, 'multi_mode');
    assert.equal((await patch(app, `/users/${id}`, { username: 'pseudo' }, admin)).json().code, 'multi_mode');
    assert.equal((await patch(app, '/auth/me', { username: 'pseudo', currentPassword: PASSWORD }, admin)).json().code, 'multi_mode');
    assert.equal((await patch(app, '/auth/me', { email: null, currentPassword: PASSWORD }, admin)).json().code, 'email_required');
    assert.ok((await members()).every((m: { username: unknown }) => m.username === null));
  });

  it('une inscription publique ne modifie aucun compte hors attente, même à adresse non vérifiée', async () => {
    await app.db.query('UPDATE app_user SET email_verified_at = NULL');
    const snapshot = async () =>
      (await app.db.query('SELECT u.*, h.name AS household FROM app_user u JOIN household h ON h.id = u.household_id ORDER BY u.id')).rows;
    const before = await snapshot();
    const response = await post(app, '/auth/signup', { ...signupBody, password: NEW_PASSWORD, displayName: 'Intrus', householdName: 'Pris' });
    assert.equal(response.statusCode, 202);
    assert.deepEqual(await snapshot(), before);
    assert.equal((await sent()).at(-1)?.subject, 'Un compte existe déjà');
  });

  it('invitation : la liste montre le même compte invité, adresse libre ou déjà prise', async () => {
    await setupAdmin(app, 'ailleurs@exemple.test', 'Autre foyer');
    await sent();
    app.mailer.sent.length = 0;
    const free = await invite('libre@exemple.test');
    const taken = await invite('AILLEURS@exemple.test');
    assert.equal(free.statusCode, 202);
    assert.equal(taken.body, free.body);
    const invited = (await members()).filter((m: { passwordSet: boolean }) => !m.passwordSet);
    const shape = (m: Record<string, unknown>) => ({ ...m, id: undefined, pendingEmail: undefined });
    assert.equal(invited.length, 2);
    assert.deepEqual(shape(invited[0]), shape(invited[1]));
    const mails = await sent();
    assert.deepEqual(
      mails.map((m) => [m.to.toLowerCase(), m.subject.startsWith('Invitation')]).sort(),
      [['ailleurs@exemple.test', false], ['libre@exemple.test', true]],
    );
    // Nouvelle invitation : pas de second compte.
    await invite('libre@exemple.test');
    await invite('ailleurs@exemple.test');
    assert.equal((await members()).length, 3);
    // Un membre du même foyer ne reçoit pas de double.
    await invite(signupBody.email);
    assert.equal((await members()).length, 3);
  });

  it('accepter une invitation ; adresse prise entre-temps : 422', async () => {
    await invite('camille@exemple.test');
    const token = linkToken((await sent()).at(-1)?.text ?? '', 'reinitialiser');
    await setupAdmin(app, 'camille@exemple.test', 'Le sien');
    const refused = await post(app, '/auth/password/reset', { token, newPassword: NEW_PASSWORD });
    assert.equal(refused.statusCode, 422);
    assert.equal(refused.json().code, 'invalid_token');
    assert.equal((await tryLogin(app, 'camille@exemple.test')).statusCode, 201, 'son compte à elle est intact');
  });

  it('un invité sans mot de passe ne compte pas comme dernier admin', async () => {
    await invite('futur@exemple.test', 'admin');
    const me = (await get(app, '/auth/me', admin)).json().id;
    const demoted = await patch(app, `/users/${me}`, { role: 'user' }, admin);
    assert.equal(demoted.statusCode, 409);
    assert.equal(demoted.json().code, 'last_admin');
    const ghost = (await members()).find((m: { pendingEmail: string | null }) => m.pendingEmail);
    assert.equal((await patch(app, `/users/${ghost.id}`, { role: 'user' }, admin)).statusCode, 200);
  });

  it('changer d’adresse : l’ancienne sert jusqu’à la confirmation de la nouvelle', async () => {
    const changed = await patch(app, '/auth/me', { email: 'neuve@exemple.test', currentPassword: PASSWORD }, admin);
    assert.equal(changed.statusCode, 200, changed.body);
    assert.deepEqual([changed.json().email, changed.json().pendingEmail], [signupBody.email, 'neuve@exemple.test']);
    const mail = (await sent()).at(-1);
    assert.equal(mail?.to, 'neuve@exemple.test');
    assert.equal((await tryLogin(app, signupBody.email)).statusCode, 201);
    assert.equal((await tryLogin(app, 'neuve@exemple.test')).statusCode, 401);
    const confirmed = await post(app, '/auth/verify', { token: linkToken(mail?.text ?? '', 'valider') });
    assert.equal(confirmed.statusCode, 204);
    assert.equal((await tryLogin(app, 'neuve@exemple.test')).statusCode, 201);
    assert.equal((await tryLogin(app, signupBody.email)).statusCode, 401);
  });

  it('adresse d’un autre compte : même réponse, et elle seule est prévenue', async () => {
    await setupAdmin(app, 'ailleurs@exemple.test', 'Autre foyer');
    await sent();
    app.mailer.sent.length = 0;
    const free = await patch(app, '/auth/me', { email: 'libre@exemple.test', currentPassword: PASSWORD }, admin);
    const taken = await patch(app, '/auth/me', { email: 'ailleurs@exemple.test', currentPassword: PASSWORD }, admin);
    assert.equal(taken.statusCode, free.statusCode);
    const shape = (response: typeof free) => ({ ...(response.json() as object), pendingEmail: undefined });
    assert.deepEqual(shape(taken), shape(free));
    const last = (await sent()).find((m) => m.to === 'ailleurs@exemple.test');
    assert.equal(last?.subject, 'Un compte existe déjà');
  });

  it('un lien ne prouve que l’adresse à laquelle il est parti', async () => {
    await patch(app, '/auth/me', { email: 'mienne@exemple.test', currentPassword: PASSWORD }, admin);
    const token = linkToken((await sent()).at(-1)?.text ?? '', 'valider');
    // Comme un envoi tardif : le lien existe encore, l'adresse demandée a changé.
    await app.db.query("UPDATE app_user SET pending_email = 'victime@exemple.test'");
    const response = await post(app, '/auth/verify', { token });
    assert.equal(response.statusCode, 422);
    assert.equal((await app.db.query('SELECT email FROM app_user')).rows[0].email, signupBody.email);
  });

  it('nettoyage : seules les inscriptions en attente partent ; un admin non vérifié reste', async () => {
    await post(app, '/auth/signup', { ...signupBody, email: 'attente@exemple.test', householdName: 'En attente' });
    await sent();
    // Admin seul, adresse non vérifiée ou absente : compte ordinaire.
    await app.db.query("UPDATE app_user SET email_verified_at = NULL WHERE email = $1", [signupBody.email]);
    await app.db.query("UPDATE app_user SET created_at = now() - interval '30 days'");
    await purge(app.db);
    const { rows } = await app.db.query('SELECT h.name FROM app_user u JOIN household h ON h.id = u.household_id');
    assert.deepEqual(rows, [{ name: 'Maison' }]);
    assert.equal((await app.db.query('SELECT count(*)::int AS n FROM household')).rows[0].n, 1);
  });
});
