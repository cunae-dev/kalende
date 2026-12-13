// Invitation d'une adresse qui a déjà un compte (#139) : le compte rejoint l'espace qui l'invite et
// quitte le sien, après un aperçu qui le prévient. Un compte n'a qu'un espace.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { createUser, login, PUBLIC_URL, setupAdmin, testApp, type Auth } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;
const monthly = (anchorDate: string) => ({ cycleUnit: 'month', cycleInterval: 1, anchorDate });

describe('rejoindre un espace avec son compte existant', () => {
  let app: App;
  let inviter: Auth;
  let guest: Auth;
  beforeEach(async () => {
    await app?.close();
    app = await testApp();
    inviter = await setupAdmin(app, 'admin@exemple.test', 'Maison');
    guest = await setupAdmin(app, 'ninon@exemple.test', 'Appartement');
    await app.mail?.idle();
    app.mailer.sent.length = 0;
  });
  after(() => app.close());

  const post = (url: string, payload: object, headers: Partial<Auth> = {}) =>
    app.inject({ method: 'POST', url: `/api/v1${url}`, payload, headers });
  const get = (url: string, headers: Auth) => app.inject({ url: `/api/v1${url}`, headers });
  const me = async (headers: Auth) => (await get('/auth/me', headers)).json();
  const invite = (email = 'Ninon@exemple.test', role = 'user') =>
    post('/users', { access: 'invitation', email, displayName: 'Ninon invitée', role }, inviter);
  const joinToken = async () => {
    await app.mail?.idle();
    const mail = app.mailer.sent.at(-1);
    assert.equal(mail?.to.toLowerCase(), 'ninon@exemple.test');
    const match = new RegExp(`${PUBLIC_URL}/rejoindre\\?token=([^,\\s]+)`).exec(mail?.text ?? '');
    assert.ok(match, mail?.text);
    return decodeURIComponent(match[1] as string);
  };
  const households = async () => (await app.db.query('SELECT name FROM household ORDER BY name')).rows.map((r) => r.name);

  it('seul membre de son espace : mail « rejoindre », aperçu, confirmation, puis l’ancien espace est supprimé', async () => {
    const free = await invite('libre@exemple.test');
    const taken = await invite();
    assert.equal(taken.statusCode, 202);
    assert.equal(taken.body, free.body, 'même réponse, adresse libre ou prise');
    const token = await joinToken();
    const mail = app.mailer.sent.at(-1);
    assert.equal(mail?.subject, 'Rejoindre Maison');
    // Le mail parle au compte existant, avec son nom, et nomme l'espace qu'il quitterait.
    assert.match(mail?.text ?? '', /Bonjour Admin, rejoindre Maison en quittant Appartement/);

    assert.equal((await post('/auth/join/preview', { token })).statusCode, 401, 'connexion requise');
    const wrong = await post('/auth/join/preview', { token }, inviter);
    assert.equal(wrong.json().code, 'wrong_account', 'seul le compte de l’adresse invitée');
    const preview = await post('/auth/join/preview', { token }, guest);
    assert.equal(preview.statusCode, 200, preview.body);
    assert.deepEqual(preview.json(), {
      householdName: 'Maison',
      currentHouseholdName: 'Appartement',
      role: 'user',
      outcome: 'delete_household',
      removedIncomes: 0,
    });

    const unconfirmed = await post('/auth/join', { token }, guest);
    assert.equal(unconfirmed.statusCode, 409);
    assert.equal(unconfirmed.json().code, 'household_deletion_required');
    assert.deepEqual(await households(), ['Appartement', 'Maison'], 'rien ne change sans confirmation');

    const other = await login(app, 'ninon@exemple.test');
    const joined = await post('/auth/join', { token, deleteHousehold: true }, guest);
    assert.equal(joined.statusCode, 200, joined.body);
    assert.equal(joined.json().user.role, 'user');
    assert.equal(joined.json().user.email, 'ninon@exemple.test');
    assert.deepEqual(await households(), ['Maison']);

    // La session qui a confirmé continue, dans le nouvel espace ; les autres sont fermées.
    assert.equal((await get('/household', guest)).json().name, 'Maison');
    assert.equal((await get('/auth/me', other)).statusCode, 401);
    // L'espace voit le compte, sans le compte invité en attente.
    const members = (await get('/users', inviter)).json() as { email: string | null; pendingEmail: string | null }[];
    assert.ok(members.some((m) => m.email === 'ninon@exemple.test'));
    assert.ok(!members.some((m) => m.pendingEmail?.toLowerCase() === 'ninon@exemple.test'));
    assert.equal((await login(app, 'ninon@exemple.test')).authorization.startsWith('Bearer '), true, 'même mot de passe');
    // Lien à usage unique.
    assert.equal((await post('/auth/join', { token, deleteHousehold: true }, guest)).json().code, 'invalid_token');
  });

  it('d’autres membres restent : on quitte l’espace sans le supprimer ; ses revenus à son nom partent', async () => {
    const second = await createUser(app, 'maud', guest);
    await app.db.query("UPDATE app_user SET role = 'admin' WHERE email = 'maud@exemple.test'");
    const guestId = (await me(guest)).id;
    const type = (await post('/references/income-types', { name: 'Primes' }, guest)).json().id;
    const income = await post('/incomes', { name: 'Salaire', incomeTypeId: type, userId: guestId, billing: { amountCents: 100000, schedule: monthly('2027-01-28') } }, guest);
    assert.equal(income.statusCode, 201, income.body);

    await invite('ninon@exemple.test', 'admin');
    const token = await joinToken();
    const preview = (await post('/auth/join/preview', { token }, guest)).json();
    assert.equal(preview.outcome, 'leave');
    assert.equal(preview.removedIncomes, 1);
    assert.equal(preview.role, 'admin');

    const joined = await post('/auth/join', { token }, guest);
    assert.equal(joined.statusCode, 200, joined.body);
    assert.equal(joined.json().user.role, 'admin');
    assert.deepEqual(await households(), ['Appartement', 'Maison']);
    assert.equal((await get('/household', second)).json().name, 'Appartement');
    assert.deepEqual((await get('/incomes', second)).json(), []);
    assert.equal(((await get('/users', second)).json() as unknown[]).length, 1);
  });

  it('dernier admin d’un espace qui garde des membres : refusé tant qu’un autre admin n’est pas nommé', async () => {
    await createUser(app, 'maud', guest);
    await invite();
    const token = await joinToken();
    assert.equal((await post('/auth/join/preview', { token }, guest)).json().outcome, 'last_admin');
    const refused = await post('/auth/join', { token }, guest);
    assert.equal(refused.statusCode, 409);
    assert.equal(refused.json().code, 'last_admin');
    assert.equal((await get('/household', guest)).json().name, 'Appartement');
    // Le lien reste valable : un autre admin nommé, il sert.
    await app.db.query("UPDATE app_user SET role = 'admin' WHERE email = 'maud@exemple.test'");
    assert.equal((await post('/auth/join', { token }, guest)).statusCode, 200);
  });

  // Décision produit (10/12/2026) : un membre désactivé compte comme membre, l'espace n'est pas supprimé.
  it('un membre désactivé compte comme membre : l’espace n’est jamais supprimé', async () => {
    await createUser(app, 'maud', guest);
    await app.db.query("UPDATE app_user SET disabled_at = now() WHERE email = 'maud@exemple.test'");
    await invite();
    const token = await joinToken();
    // Il n'administre pas : la personne reste la dernière admin active.
    assert.equal((await post('/auth/join/preview', { token }, guest)).json().outcome, 'last_admin');
    const refused = await post('/auth/join', { token, deleteHousehold: true }, guest);
    assert.equal(refused.json().code, 'last_admin', 'deleteHousehold ne force pas la suppression');
    assert.deepEqual(await households(), ['Appartement', 'Maison']);
  });

  it('le lien ne sert pas à choisir un mot de passe, ni à un membre déjà dans l’espace', async () => {
    await invite();
    const token = await joinToken();
    const reset = await post('/auth/password/reset', { token, newPassword: 'un tout nouveau mot de passe' });
    assert.equal(reset.statusCode, 422);
    assert.equal(reset.json().code, 'invalid_token');
    assert.equal((await post('/auth/join/preview', { token }, guest)).statusCode, 200, 'toujours utilisable pour rejoindre');
    // Membre de l'espace qui invite : pas de lien « rejoindre », le mail « compte existant ».
    app.mailer.sent.length = 0;
    await post('/users', { access: 'invitation', email: 'admin@exemple.test', displayName: 'Moi', role: 'user' }, inviter);
    await app.mail?.idle();
    assert.doesNotMatch(app.mailer.sent.at(-1)?.text ?? '', /rejoindre\?token=/);
  });

  it('inscription pas encore validée : pas de lien, le mail « compte existant »', async () => {
    await app.db.query("UPDATE app_user SET signup_pending = true WHERE email = 'ninon@exemple.test'");
    await invite();
    await app.mail?.idle();
    assert.equal(app.mailer.sent.at(-1)?.subject, 'Un compte existe déjà');
  });
});
