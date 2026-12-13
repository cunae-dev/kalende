import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { MailMessage } from '../src/mail/mailer.ts';
import { login, PASSWORD, PUBLIC_URL, setupAdmin, signupBody, testApp, type Auth, problemBody } from './helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>;
const NEW_PASSWORD = 'un tout nouveau mot de passe';

const tokenOf = (mail: MailMessage | undefined) =>
  decodeURIComponent(/reinitialiser\?token=([^,\s]+)/.exec(mail?.text ?? '')?.[1] as string);

describe('mot de passe oublié et réinitialisation (#34)', () => {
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

  const forgot = async (email: string) => {
    const response = await app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { identifier: email } });
    await app.mail?.idle();
    return response;
  };
  const reset = (token: string, newPassword = NEW_PASSWORD) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/password/reset', payload: { token, newPassword } });
  const tryLogin = (email: string, password: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: email, password } });

  const resetWithCode = (code: string, identifier = signupBody.email) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/password/reset', payload: { identifier, code, newPassword: NEW_PASSWORD } });
  const codeOf = (mail: MailMessage | undefined) => {
    const code = /^([0-9]{6})$/m.exec(mail?.text ?? '')?.[1];
    assert.ok(code, 'le mail contient un code à six chiffres sur sa propre ligne');
    return code;
  };

  it('le code et le lien du même mail partagent un usage unique', async () => {
    await forgot(signupBody.email);
    const mail = app.mailer.sent[0];
    const code = codeOf(mail);
    assert.equal((await resetWithCode(code, 'autre@exemple.test')).json().code, 'invalid_token');
    assert.equal((await resetWithCode(code)).statusCode, 204);
    assert.equal((await resetWithCode(code)).json().code, 'invalid_token');
    assert.equal((await reset(tokenOf(mail))).json().code, 'invalid_token');
    assert.equal((await tryLogin(signupBody.email, NEW_PASSWORD)).statusCode, 201);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: admin })).statusCode, 401);

    await forgot(signupBody.email);
    const nextMail = app.mailer.sent[1];
    assert.equal((await reset(tokenOf(nextMail))).statusCode, 204);
    assert.equal((await resetWithCode(codeOf(nextMail))).json().code, 'invalid_token');
  });

  it('cinq erreurs bloquent le code en laissant le lien valable et le code expire après 30 minutes', async () => {
    await forgot(signupBody.email);
    const mail = app.mailer.sent[0];
    const code = codeOf(mail);
    const wrong = code === '000000' ? '000001' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      assert.equal((await resetWithCode(wrong)).json().code, 'invalid_token');
    }
    assert.equal((await resetWithCode(code)).json().code, 'invalid_token');
    assert.equal((await reset(tokenOf(mail))).statusCode, 204);

    await forgot(signupBody.email);
    await app.db.query("UPDATE email_token SET expires_at = now() - interval '1 second'");
    assert.equal((await resetWithCode(codeOf(app.mailer.sent[1]))).json().code, 'invalid_token');
    assert.equal((await tryLogin(signupBody.email, NEW_PASSWORD)).statusCode, 201);
  });

  it('lien valide : 204, nouveau mot de passe seul valable, toutes les sessions fermées', async () => {
    const other = await login(app, signupBody.email);
    await forgot(signupBody.email);
    const mail = app.mailer.sent[0];
    assert.equal(mail?.to, signupBody.email);
    assert.match(mail?.text ?? '', new RegExp(`${PUBLIC_URL}/reinitialiser\\?token=.+valable 30 minutes`));
    assert.equal((await reset(tokenOf(mail))).statusCode, 204);
    for (const headers of [admin, other]) {
      assert.equal((await app.inject({ url: '/api/v1/auth/me', headers })).statusCode, 401);
    }
    assert.equal((await tryLogin(signupBody.email, PASSWORD)).statusCode, 401);
    assert.equal((await tryLogin(signupBody.email, NEW_PASSWORD)).statusCode, 201);
  });

  it('lien réutilisé, expiré ou inconnu : même 422 invalid_token', async () => {
    await forgot(signupBody.email);
    const token = tokenOf(app.mailer.sent[0]);
    assert.equal((await reset(token)).statusCode, 204);
    const reused = await reset(token, 'encore un autre mot de passe');
    await forgot(signupBody.email);
    await app.db.query("UPDATE email_token SET expires_at = now() - interval '1 second'");
    const expired = await reset(tokenOf(app.mailer.sent[1]));
    const unknown = await reset('inconnu');
    for (const response of [reused, expired, unknown]) {
      assert.equal(response.statusCode, 422);
      assert.equal(response.json().code, 'invalid_token');
      assert.equal(problemBody(response.body), problemBody(unknown.body));
    }
    assert.equal((await tryLogin(signupBody.email, NEW_PASSWORD)).statusCode, 201);
  });

  it('compte inconnu ou désactivé : même 202, aucun mail', async () => {
    const known = await forgot(signupBody.email);
    app.mailer.sent.length = 0;
    const unknown = await forgot('personne@exemple.test');
    await app.db.query('UPDATE app_user SET disabled_at = now()');
    const disabled = await forgot(signupBody.email);
    for (const response of [unknown, disabled]) {
      assert.equal(response.statusCode, 202);
      assert.equal(response.body, known.body);
    }
    assert.equal(app.mailer.sent.length, 0);
  });

  it('un nouveau lien invalide le précédent', async () => {
    await forgot(signupBody.email);
    await forgot(signupBody.email);
    const [first, second] = app.mailer.sent;
    assert.equal((await reset(tokenOf(first))).json().code, 'invalid_token');
    assert.equal((await reset(tokenOf(second))).statusCode, 204);
  });

  it('deux demandes concurrentes laissent un seul lien de réinitialisation actif', async () => {
    const locker = await app.db.connect();
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM app_user WHERE email = $1 FOR UPDATE', [signupBody.email]);
    const requests = Promise.all([forgot(signupBody.email), forgot(signupBody.email)]);
    try {
      let waiting = 0;
      const until = Date.now() + 4000;
      while (waiting !== 2 && Date.now() < until) {
        const { rows } = await app.db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        waiting = rows[0]?.n ?? 0;
        if (waiting !== 2) await delay(20);
      }
      assert.equal(waiting, 2, 'les deux émissions doivent se chevaucher');
    } finally {
      await locker.query('ROLLBACK');
      locker.release();
    }
    assert.deepEqual((await requests).map((response) => response.statusCode), [202, 202]);
    assert.equal(app.mailer.sent.length, 2);
    const { rows } = await app.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM email_token WHERE purpose = 'reset_password' AND used_at IS NULL",
    );
    assert.equal(rows[0]?.n, 1);
  });

  it('compte désactivé entre la demande et le clic : lien refusé', async () => {
    await forgot(signupBody.email);
    await app.db.query('UPDATE app_user SET disabled_at = now()');
    assert.equal((await reset(tokenOf(app.mailer.sent[0]))).json().code, 'invalid_token');
  });

  it('inscription jamais validée : le lien choisit le mot de passe et valide l’adresse', async () => {
    await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'neuf@exemple.test' } });
    await forgot('neuf@exemple.test');
    const mail = app.mailer.sent.find((m) => m.subject === 'Nouveau mot de passe');
    assert.equal((await reset(tokenOf(mail))).statusCode, 204);
    assert.equal((await tryLogin('neuf@exemple.test', NEW_PASSWORD)).statusCode, 201);
  });

  it('invitation : le membre choisit son mot de passe avec le lien, puis se connecte', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: admin,
      payload: { access: 'invitation', email: 'camille@exemple.test', displayName: 'Camille', role: 'user' },
    });
    await app.mail?.idle();
    const invitation = app.mailer.sent.find((m) => m.subject.startsWith('Invitation'));
    assert.equal((await reset(tokenOf(invitation))).statusCode, 204);
    const response = await tryLogin('camille@exemple.test', NEW_PASSWORD);
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().user.emailVerified, true);
    const members = (await app.inject({ url: '/api/v1/users', headers: admin })).json();
    assert.equal(members.find((u: { email: string }) => u.email === 'camille@exemple.test').emailVerified, true);
    assert.equal((await reset(tokenOf(invitation))).json().code, 'invalid_token');
  });

  it('jeton de validation d’adresse refusé ici (usage différent)', async () => {
    await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'neuf@exemple.test' } });
    await app.mail?.idle();
    const verify = app.mailer.sent.find((m) => m.to === 'neuf@exemple.test');
    const token = decodeURIComponent(/valider\?token=([^,\s]+)/.exec(verify?.text ?? '')?.[1] as string);
    assert.equal((await reset(token)).json().code, 'invalid_token');
  });

  it('nouveau mot de passe trop court : 422 sur newPassword, le lien reste valable', async () => {
    await forgot(signupBody.email);
    const token = tokenOf(app.mailer.sent[0]);
    const response = await reset(token, 'court');
    assert.deepEqual(response.json().errors.map((e: { field: string }) => e.field), ['newPassword']);
    assert.equal((await reset(token)).statusCode, 204);
  });

  it('limite par client sur les demandes (429)', async () => {
    const limited = await testApp({ loginRateLimit: { max: 2, timeWindow: '1 minute' } });
    try {
      const statuses = [];
      for (let i = 0; i < 3; i += 1) {
        statuses.push(
          (await limited.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { identifier: 'a@b.test' } })).statusCode,
        );
      }
      assert.deepEqual(statuses, [202, 202, 429]);
    } finally {
      await limited.close();
    }
  });
});

it('la réinitialisation laisse une seule version des identifiants face à une connexion en cours', async () => {
  const app = await testApp();
  try {
    const previous = await setupAdmin(app);
    await app.mail?.idle();
    app.mailer.sent.length = 0;
    const identifier = signupBody.email;
    await app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { identifier } });
    await app.mail?.idle();
    const [reset, connecting] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/auth/password/reset', payload: { token: tokenOf(app.mailer.sent[0]!), newPassword: NEW_PASSWORD } }),
      app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier, password: PASSWORD } }),
    ]);
    assert.equal(reset.statusCode, 204, reset.body);
    assert.ok([201, 401].includes(connecting.statusCode), connecting.body);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: previous })).statusCode, 401);
    if (connecting.statusCode === 201) {
      const headers = { authorization: `Bearer ${connecting.json().token}` };
      assert.equal((await app.inject({ url: '/api/v1/auth/me', headers })).statusCode, 401);
    }
    const current = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier, password: NEW_PASSWORD } });
    assert.equal(current.statusCode, 201, current.body);
  } finally {
    await app.close();
  }
});
