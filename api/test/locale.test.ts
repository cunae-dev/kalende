// Langue du compte (#83) : mails et listes préremplies dans la langue choisie, français par défaut.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DEFAULTS } from '../src/defaults.ts';
import { MemoryMailer } from '../src/mail/mailer.ts';
import { MailService } from '../src/mail/service.ts';
import { MAILS_DIR, renderMail } from '../src/mail/templates.ts';
import { FIXTURE_MAILS, freshDb, PASSWORD, PUBLIC_URL, SECRET, signupBody, testApp, type Auth } from './helpers.ts';

const sorted = (names: readonly string[]) => [...names].sort((a, b) => a.localeCompare(b));

describe('langue du compte (#83)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let mailer: MemoryMailer;
  before(async () => {
    const db = await freshDb();
    mailer = new MemoryMailer();
    // Vrais modèles d'api/mails/ : on vérifie la langue des mails envoyés.
    const mail = new MailService({ db, mailer, secret: SECRET, publicUrl: PUBLIC_URL, templatesDir: MAILS_DIR });
    app = await testApp({ db, mail });
  });
  after(() => app.close());

  const signup = (email: string, locale?: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email, ...(locale ? { locale } : {}) } });
  const verifyAndLogin = async (email: string): Promise<Auth> => {
    await app.db.query('UPDATE app_user SET email_verified_at = now(), signup_pending = false WHERE email = $1', [email]);
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: email, password: PASSWORD } });
    return { authorization: `Bearer ${login.json().token}` };
  };
  const names = async (auth: Auth, kind: string) =>
    (await app.inject({ url: `/api/v1/references/${kind}`, headers: auth })).json().map((r: { name: string }) => r.name);

  it('inscription en anglais : mail, listes préremplies et compte en anglais', async () => {
    assert.equal((await signup('en@exemple.test', 'en')).statusCode, 202);
    await app.mail?.idle();
    const mail = mailer.sent.at(-1);
    assert.equal(mail?.to, 'en@exemple.test');
    assert.match(mail?.subject ?? '', /^Your Kalende code: \d{6}$/);
    assert.match(mail?.text ?? '', /valid for 30 minutes/);
    assert.match(mail?.html ?? '', /<html lang="en">/);
    const auth = await verifyAndLogin('en@exemple.test');
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: auth })).json().locale, 'en');
    assert.deepEqual(sorted(await names(auth, 'categories')), sorted(DEFAULTS.en.category));
    assert.deepEqual(sorted(await names(auth, 'income-types')), sorted(DEFAULTS.en.income_type));
    assert.deepEqual(await names(auth, 'payment-methods'), []);
  });

  it('sans langue : français, locale null', async () => {
    await signup('fr@exemple.test');
    await app.mail?.idle();
    assert.match(mailer.sent.at(-1)?.subject ?? '', /^Votre code Kalende/);
    const auth = await verifyAndLogin('fr@exemple.test');
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: auth })).json().locale, null);
    assert.deepEqual(sorted(await names(auth, 'categories')), sorted(DEFAULTS.fr.category));
    assert.deepEqual(await names(auth, 'payment-methods'), []);
  });

  it('changer de langue sans mot de passe ; langue inconnue refusée ; null revient au défaut', async () => {
    const auth = await verifyAndLogin('fr@exemple.test');
    const patch = (locale: unknown) => app.inject({ method: 'PATCH', url: '/api/v1/auth/me', headers: auth, payload: { locale } });
    assert.equal((await patch('en')).json().locale, 'en');
    assert.equal((await patch('xx')).statusCode, 422);
    assert.equal((await patch(null)).json().locale, null);
    await patch('en');
    // Le mail suit la langue du compte.
    await app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { identifier: 'fr@exemple.test' } });
    await app.mail?.idle();
    assert.equal(mailer.sent.at(-1)?.subject, 'Choose a new Kalende password');
  });

  it('un membre ajouté reçoit la langue de l’admin ; l’invitation part dans cette langue', async () => {
    const auth = await verifyAndLogin('en@exemple.test');
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: auth,
      payload: { access: 'invitation', email: 'membre@exemple.test', displayName: 'Sam', role: 'user' },
    });
    assert.equal(response.statusCode, 202);
    await app.mail?.idle();
    const mail = mailer.sent.at(-1);
    assert.equal(mail?.subject, 'Invitation to join Maison on Kalende');
    assert.match(mail?.text ?? '', /valid for 72 hours/);
    const { rows } = await app.db.query("SELECT locale FROM app_user WHERE pending_email = 'membre@exemple.test'");
    assert.deepEqual(rows, [{ locale: 'en' }]);
  });
});

describe('modèles de mail par langue (#83)', () => {
  const variables = { displayName: 'Lou', code: '123456', link: 'https://x.test/l', expiresIn: '30 minutes', householdName: 'Maison' };
  it('chaque modèle anglais se rend, sans variable oubliée', async () => {
    for (const usage of ['verify-email', 'confirm-email', 'account-exists', 'reset-password', 'invite'] as const) {
      const mail = await renderMail(usage, variables, MAILS_DIR, 'en');
      assert.doesNotMatch(mail.subject + mail.text + mail.html, /\{\{|Bonjour|Ce mail/, usage);
    }
  });
  it('langue sans modèle : le français prend le relais', async () => {
    const mail = await renderMail('verify-email', variables, FIXTURE_MAILS, 'en');
    const french = await renderMail('verify-email', variables, FIXTURE_MAILS, 'fr');
    assert.deepEqual(mail, french);
  });
});
