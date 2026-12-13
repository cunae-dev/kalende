import { purge } from '../src/purge.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { Writable } from 'node:stream';
import { after, beforeEach, describe, it } from 'node:test';
import { hashToken } from '../src/auth.ts';
import { parseMailConfig } from '../src/mail/config.ts';
import nodemailer from 'nodemailer';
import pg from 'pg';
import { SmtpMailer, type MailMessage } from '../src/mail/mailer.ts';
import { MAILS_DIR, renderMail } from '../src/mail/templates.ts';
import { FIXTURE_MAILS, PASSWORD, PUBLIC_URL, setupAdmin, signupBody, testApp, type Auth, problemBody } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;

const VARIABLES = {
  'verify-email': { displayName: 'A', code: '123456', link: 'https://x/valider?token=t', expiresIn: '30 minutes' },
  'account-exists': { link: 'https://x/' },
  'reset-password': { displayName: 'A', code: '001234', link: 'https://x/reinitialiser?token=t', expiresIn: '30 minutes' },
  invite: { displayName: 'A', householdName: 'Foyer', link: 'https://x/reinitialiser?token=t', expiresIn: '72 heures' },
  join: { displayName: 'A', householdName: 'Espace B', currentHouseholdName: 'Espace A', link: 'https://x/rejoindre?token=t', expiresIn: '72 heures' },
} as const;

describe('modèles de mail', () => {
  it('remplit sujet, texte et HTML ; échappe les variables dans le HTML seulement', async () => {
    const mail = await renderMail('verify-email', { ...VARIABLES['verify-email'], displayName: '<b>Zoé & co</b>' }, FIXTURE_MAILS);
    assert.equal(mail.subject, 'Validez votre adresse, <b>Zoé & co</b>');
    assert.match(mail.text, /Bonjour <b>Zoé & co<\/b>, code 123456/);
    assert.match(mail.html, /<p>Bonjour &lt;b&gt;Zoé &amp; co&lt;\/b&gt;<\/p>/);
    assert.match(mail.html, /<title>Validez votre adresse, &lt;b&gt;Zoé &amp; co&lt;\/b&gt;<\/title>/);
    assert.doesNotMatch(mail.html, /\{\{/);
  });

  it('sujet sur une ligne : un saut de ligne dans un nom ne crée pas d’en-tête', async () => {
    const mail = await renderMail('verify-email', { ...VARIABLES['verify-email'], displayName: 'A\r\nBcc: x@y.test' }, FIXTURE_MAILS);
    assert.doesNotMatch(mail.subject, /[\r\n]/);
  });

  it('variable non fournie : erreur qui nomme le fichier et la variable', async () => {
    await assert.rejects(renderMail('invite', { displayName: 'A' }, FIXTURE_MAILS), /invite\/subject\.txt.*householdName/);
  });

  // Modèles réels (#33, api/mails/) : chacun se rend avec exactement les variables fournies.
  it('modèles réels d’api/mails/ : tous les usages se rendent avec les variables du code', { skip: !existsSync(new URL('layout.html', MAILS_DIR)) && 'api/mails/ pas encore sur cette branche (MR #33)' }, async () => {
    for (const [usage, variables] of Object.entries(VARIABLES)) {
      const mail = await renderMail(usage as keyof typeof VARIABLES, variables);
      assert.ok(mail.subject && mail.text && mail.html, usage);
      assert.doesNotMatch(mail.html + mail.text, /\{\{/, usage);
    }
  });

  it('SMTP : nodemailer compose un mail texte + HTML en UTF-8', async () => {
    const mailer = new SmtpMailer(
      { host: 'inutilisé', port: 587, secure: 'starttls', user: undefined, password: undefined, from: 'Kalende <no-reply@kalende.test>' },
      nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' }),
    );
    const info = await mailer.send({ to: 'zoe@exemple.test', subject: 'Évite le spam', text: 'texte é', html: '<p>html é</p>' });
    const raw = String(info.message);
    assert.match(raw, /^From: Kalende <no-reply@kalende\.test>$/m);
    assert.match(raw, /^To: zoe@exemple\.test$/m);
    assert.match(raw, /^Subject: =\?UTF-8\?/m);
    assert.match(raw, /multipart\/alternative/);
    assert.match(raw, /text\/plain; charset=utf-8/);
    assert.match(raw, /text\/html; charset=utf-8/);
  });

  it('SMTP : un serveur qui ne salue pas interrompt l’envoi sans attendre l’arrêt du serveur', async () => {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => { sockets.add(socket); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    const mailer = new SmtpMailer({
      host: '127.0.0.1', port, secure: 'starttls', user: undefined, password: undefined, from: 'noreply@example.invalid',
    });
    try {
      const result = await Promise.race([
        mailer.send({ to: 'recipient@example.invalid', subject: 'Témoin', text: 'Témoin', html: '<p>Témoin</p>' })
          .then(() => 'sent', (error: { code?: string }) => error.code),
        delay(7000, 'pending', { ref: false }),
      ]);
      assert.equal(result, 'ETIMEDOUT');
    } finally {
      mailer.close();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => { server.close(() => resolve()); });
    }
  });
});

describe('configuration des mails', () => {
  const base = { SMTP_HOST: 'smtp.exemple.test', SMTP_FROM: 'Kalende <no-reply@kalende.test>', KALENDE_SECRET: 'x'.repeat(32), KALENDE_PUBLIC_URL: 'https://app.kalende.test/' };
  it('KALENDE_PUBLIC_URL : majuscules et port par défaut acceptés, origine normalisée reprise', () => {
    const cases = [
      ['https://App.Kalende.FR', 'https://app.kalende.fr'],
      ['HTTPS://app.kalende.fr/', 'https://app.kalende.fr'],
      ['https://app.kalende.fr:443', 'https://app.kalende.fr'],
      ['https://App.Kalende.fr:443//', 'https://app.kalende.fr'],
      ['http://LocalHost:80', 'http://localhost'],
      ['https://app.kalende.fr:8443', 'https://app.kalende.fr:8443'],
      ['http://127.0.0.1:3000', 'http://127.0.0.1:3000'],
    ] as const;
    for (const [value, expected] of cases) {
      assert.equal(parseMailConfig({ ...base, KALENDE_PUBLIC_URL: value }, true)?.publicUrl, expected, value);
    }
  });

  it('inscription ouverte sans SMTP_HOST : refusé ; fermée : aucun mail', () => {
    assert.throws(() => parseMailConfig({}, true), /SMTP_HOST/);
    assert.equal(parseMailConfig({}, false), null);
  });
  it('valeurs par défaut et normalisation', () => {
    assert.deepEqual(parseMailConfig(base, true), {
      smtp: { host: 'smtp.exemple.test', port: 587, secure: 'starttls', user: undefined, password: undefined, from: base.SMTP_FROM },
      secret: base.KALENDE_SECRET,
      publicUrl: 'https://app.kalende.test',
    });
    assert.equal(parseMailConfig({ ...base, SMTP_SECURE: 'tls' }, true)?.smtp?.port, 465);
  });
  it('refuse une clé courte, une adresse publique invalide, un mode TLS inconnu, sans expéditeur', () => {
    assert.throws(() => parseMailConfig({ ...base, KALENDE_SECRET: 'court' }, true), /KALENDE_SECRET/);
    assert.throws(() => parseMailConfig({ ...base, KALENDE_PUBLIC_URL: 'app.kalende.fr' }, true), /KALENDE_PUBLIC_URL/);
    assert.throws(() => parseMailConfig({ ...base, KALENDE_PUBLIC_URL: 'https://app.kalende.fr/web' }, true), /KALENDE_PUBLIC_URL/);
    for (const value of [
      'https://app.kalende.fr?x=1', 'https://app.kalende.fr?', 'https://app.kalende.fr#a', 'https://moi@app.kalende.fr',
      'https://app.kalende.fr/a/..', 'ftp://app.kalende.fr', 'https://', '',
    ]) {
      assert.throws(() => parseMailConfig({ ...base, KALENDE_PUBLIC_URL: value }, true), /KALENDE_PUBLIC_URL/, value);
    }
    assert.throws(() => parseMailConfig({ ...base, SMTP_SECURE: 'non' }, true), /SMTP_SECURE/);
    assert.throws(() => parseMailConfig({ ...base, SMTP_FROM: '' }, true), /SMTP_FROM/);
  });
});

describe('validation de l’adresse par lien ou code', () => {
  let app: App;
  let logs: string;
  beforeEach(async () => {
    await app?.close();
    logs = '';
    const stream = new Writable({ write: (chunk, _enc, done) => { logs += chunk.toString(); done(); } });
    app = await testApp({ logger: { level: 'info', stream } });
  });
  after(() => app.close());

  const signup = async (payload: object = signupBody) => {
    const response = await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload });
    await app.mail?.idle();
    return response;
  };
  // Inscription (#75) : le mot de passe choisi est joint, comme le fait l'app.
  const verify = (payload: object) => app.inject({ method: 'POST', url: '/api/v1/auth/verify', payload: { password: PASSWORD, ...payload } });
  const lastMail = () => app.mailer.sent.at(-1) as MailMessage;
  const parse = (mail: MailMessage) => ({
    code: /code (\d{6})/.exec(mail.text)?.[1] as string,
    token: decodeURIComponent(/valider\?token=([^,\s]+)/.exec(mail.text)?.[1] as string),
  });
  const expire = () => app.db.query("UPDATE email_token SET expires_at = now() - interval '1 second'");

  it('inscription : mail de validation avec lien et code ; seules les empreintes sont en base', async () => {
    await signup();
    assert.equal(app.mailer.sent.length, 1);
    const mail = lastMail();
    assert.equal(mail.to, signupBody.email);
    assert.match(mail.text, new RegExp(`${PUBLIC_URL}/valider\\?token=`));
    assert.match(mail.text, /valable 30 minutes/);
    const { code, token } = parse(mail);
    assert.match(code, /^\d{6}$/);
    const { rows } = await app.db.query('SELECT token_hash, code_hash, purpose FROM email_token');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].purpose, 'verify_email');
    assert.equal(rows[0].token_hash, hashToken(token));
    assert.notEqual(rows[0].code_hash, code);
    assert.doesNotMatch(JSON.stringify(rows), new RegExp(code));
  });

  it('validation par lien : 201, session ouverte, adresse validée ; lien et code ensuite refusés', async () => {
    await signup();
    const { code, token } = parse(lastMail());
    const response = await verify({ token });
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().user.emailVerified, true);
    const me = await app.inject({ url: '/api/v1/auth/me', headers: { authorization: `Bearer ${response.json().token}` } });
    assert.equal(me.statusCode, 200);
    for (const payload of [{ token }, { email: signupBody.email, code }]) {
      const again = await verify(payload);
      assert.equal(again.statusCode, 422);
      assert.equal(again.json().code, 'invalid_code');
    }
  });

  it('validation avec une seule connexion : un mauvais mot de passe laisse le lien utilisable', async () => {
    await app.close();
    const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 1000 });
    app = await testApp({ db });
    await signup();
    const { token } = parse(lastMail());
    const wrong = await verify({ token, password: 'mot de passe invalide' });
    assert.equal(wrong.statusCode, 422, wrong.body);
    assert.equal(wrong.json().code, 'invalid_password');
    assert.equal((await verify({ token })).statusCode, 201);
  });

  it('validation par code (adresse sans tenir compte de la casse) ; code réutilisé refusé', async () => {
    await signup();
    const { code } = parse(lastMail());
    assert.equal((await verify({ email: 'ADMIN@exemple.test', code })).statusCode, 201);
    assert.equal((await verify({ email: signupBody.email, code })).json().code, 'invalid_code');
    assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: signupBody.email, password: PASSWORD } })).statusCode, 201);
  });

  it('lien ou code expiré : 422 invalid_code', async () => {
    await signup();
    const { code, token } = parse(lastMail());
    await expire();
    assert.equal((await verify({ token })).json().code, 'invalid_code');
    assert.equal((await verify({ email: signupBody.email, code })).json().code, 'invalid_code');
  });

  it('4 essais faux : le bon code passe encore', async () => {
    await signup();
    const { code } = parse(lastMail());
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) assert.equal((await verify({ email: signupBody.email, code: wrong })).statusCode, 422);
    assert.equal((await verify({ email: signupBody.email, code })).statusCode, 201, 'après 4 essais faux, le bon code passe');
  });

  it('5 essais faux : code invalidé', async () => {
    await signup();
    const { code } = parse(lastMail());
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) await verify({ email: signupBody.email, code: wrong });
    assert.equal((await verify({ email: signupBody.email, code })).json().code, 'invalid_code');
  });

  it('même réponse pour un jeton inconnu, un code d’une adresse inconnue, un code faux', async () => {
    await signup();
    const responses = [
      await verify({ token: 'inconnu' }),
      await verify({ email: 'personne@exemple.test', code: '123456' }),
      await verify({ email: signupBody.email, code: '000000' }),
    ];
    assert.deepEqual(responses.map((r) => r.statusCode), [422, 422, 422]);
    assert.ok(responses.every((r) => problemBody(r.body) === problemBody(responses[0]?.body ?? '')));
    assert.equal((await verify({ email: signupBody.email, code: '12345' })).json().code, 'validation_failed');
  });

  it('renvoi : 202 identique ; mail seulement pour une inscription en attente ; l’ancien code ne vaut plus', async () => {
    await signup();
    const first = parse(lastMail());
    const resend = (email: string) => app.inject({ method: 'POST', url: '/api/v1/auth/verify/resend', payload: { email } });
    const responses = [await resend(signupBody.email), await resend('personne@exemple.test')];
    await app.mail?.idle();
    assert.ok(responses.every((r) => r.statusCode === 202 && r.body === responses[0]?.body));
    assert.equal(app.mailer.sent.length, 2);
    const second = parse(lastMail());
    assert.equal((await verify({ token: first.token })).statusCode, 422);
    assert.equal((await verify({ token: second.token })).statusCode, 201);
    await resend(signupBody.email);
    await app.mail?.idle();
    assert.equal(app.mailer.sent.length, 2, 'adresse validée : pas de mail');
  });

  it('inscription sur une adresse validée : mail « compte existant », pas de code', async () => {
    await setupAdmin(app);
    app.mailer.sent.length = 0;
    await signup();
    assert.equal(app.mailer.sent.length, 1);
    assert.equal(lastMail().subject, 'Un compte existe déjà');
    assert.match(lastMail().text, new RegExp(`${PUBLIC_URL}/`));
    assert.doesNotMatch(lastMail().text, /code|token/);
  });

  it('compte désactivé : la validation est refusée', async () => {
    await signup();
    const { token } = parse(lastMail());
    await app.db.query('UPDATE app_user SET disabled_at = now()');
    assert.equal((await verify({ token })).json().code, 'invalid_code');
  });

  it('3 mails par adresse et par heure : le 4e ne part pas, réponse inchangée', async () => {
    for (let i = 0; i < 4; i += 1) {
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/resend', payload: { email: signupBody.email } });
      assert.equal(response.statusCode, 202);
      if (i === 0) await signup();
    }
    await app.mail?.idle();
    assert.equal(app.mailer.sent.length, 3);
  });

  it('limite atteinte : une nouvelle demande ne détruit ni le lien ni le code déjà reçus (#74)', async () => {
    await signup();
    for (let i = 0; i < 2; i += 1) {
      await app.inject({ method: 'POST', url: '/api/v1/auth/verify/resend', payload: { email: signupBody.email } });
      await app.mail?.idle();
    }
    assert.equal(app.mailer.sent.length, 3);
    const { token } = parse(lastMail());
    const before = await app.db.query('SELECT id, attempts FROM email_token ORDER BY created_at');
    // 4e et 5e demandes : bloquées par la limite, rien ne doit changer.
    for (let i = 0; i < 2; i += 1) {
      await app.inject({ method: 'POST', url: '/api/v1/auth/verify/resend', payload: { email: signupBody.email } });
      await app.mail?.idle();
    }
    assert.equal(app.mailer.sent.length, 3);
    assert.deepEqual((await app.db.query('SELECT id, attempts FROM email_token ORDER BY created_at')).rows, before.rows);
    assert.equal((await verify({ token })).statusCode, 201, 'le dernier lien reçu marche encore');
  });

  it('limite par adresse respectée aussi pour des demandes simultanées', async () => {
    await signup();
    await Promise.all(
      Array.from({ length: 6 }, () =>
        app.inject({ method: 'POST', url: '/api/v1/auth/verify/resend', payload: { email: signupBody.email } }),
      ),
    );
    await app.mail?.idle();
    assert.equal(app.mailer.sent.length, 3);
  });

  it('journaux : ni adresse, ni jeton, ni code', async () => {
    await signup();
    const { code, token } = parse(lastMail());
    await verify({ token });
    assert.match(logs, /mail envoyé/);
    for (const secret of [signupBody.email, code, token]) assert.ok(!logs.includes(secret), secret);
  });

  it('invitation : lien vers /reinitialiser avec le nom du foyer, valable 72 h ; nouvelle invitation possible', async () => {
    const admin: Auth = await setupAdmin(app);
    const invite = (email: string) =>
      app.inject({ method: 'POST', url: '/api/v1/users', headers: admin, payload: { access: 'invitation', email, displayName: 'Camille', role: 'user' } });
    await invite('camille@exemple.test');
    await app.mail?.idle();
    assert.equal(lastMail().to, 'camille@exemple.test');
    assert.equal(lastMail().subject, 'Invitation au foyer Maison');
    assert.match(lastMail().text, new RegExp(`${PUBLIC_URL}/reinitialiser\\?token=.+valable 72 heures`));
    const { rows } = await app.db.query("SELECT expires_at - created_at > interval '71 hours' AS long FROM email_token WHERE purpose = 'invite'");
    assert.deepEqual(rows, [{ long: true }]);
    await invite('camille@exemple.test');
    await app.mail?.idle();
    assert.equal(app.mailer.sent.filter((m) => m.subject.startsWith('Invitation')).length, 2);
    const tokens = await app.db.query("SELECT count(*)::int AS n FROM email_token WHERE purpose = 'invite' AND used_at IS NULL");
    assert.equal(tokens.rows[0].n, 1, 'la nouvelle invitation remplace l’ancienne');
    await invite(signupBody.email);
    await app.mail?.idle();
    assert.equal(lastMail().subject, 'Un compte existe déjà');
  });

  it('nettoyage : inscriptions non validées depuis 7 jours supprimées avec leur foyer ; le reste gardé', async () => {
    await signup();
    await signup({ ...signupBody, email: 'recent@exemple.test', householdName: 'Récent' });
    await setupAdmin(app, 'valide@exemple.test', 'Validé');
    await app.db.query("UPDATE app_user SET created_at = now() - interval '8 days' WHERE email IN ('admin@exemple.test', 'valide@exemple.test')");
    await purge(app.db);
    const { rows } = await app.db.query('SELECT u.email, h.name FROM app_user u JOIN household h ON h.id = u.household_id ORDER BY u.email');
    assert.deepEqual(rows, [
      { email: 'recent@exemple.test', name: 'Récent' },
      { email: 'valide@exemple.test', name: 'Validé' },
    ]);
    assert.equal((await app.db.query("SELECT count(*)::int AS n FROM household WHERE name = 'Maison'")).rows[0].n, 0);
  });
});
