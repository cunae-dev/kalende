// #55 : commandes d'exploitation, sur une vraie base, lancées comme par l'exploitant.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { after, before, describe, it } from 'node:test';
import { resendMail } from '../src/admin.ts';
import { MemoryMailer } from '../src/mail/mailer.ts';
import { MailService } from '../src/mail/service.ts';
import { FIXTURE_MAILS, PASSWORD, PUBLIC_URL, SECRET, setupAdmin, signupBody, testApp, type Auth } from './helpers.ts';

const run = promisify(execFile);
const CLI = new URL('../src/cli.ts', import.meta.url).pathname;
// Sans SMTP : la CLI ne doit pas tenter d'envoi.
const env = { ...process.env, KALENDE_MODE: 'multi', SMTP_HOST: '' };
const cli = (args: string[], stdin?: string) => {
  const child = run(process.execPath, [CLI, ...args], { env });
  child.child.stdin?.end(stdin ?? '');
  return child;
};
const fails = (promise: Promise<unknown>, code: number, pattern: RegExp) =>
  assert.rejects(promise, (error: { code: number; stderr: string }) => error.code === code && pattern.test(error.stderr));

describe('commandes d’exploitation (#55)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    // Contenu financier qui ne doit jamais apparaître dans une sortie.
    await app.inject({
      method: 'POST',
      url: '/api/v1/commitments',
      headers: admin,
      payload: { name: 'Contenu-financier-secret', billing: { amountCents: 123_456, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } } },
    });
    await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'attente@exemple.test' } });
  });
  after(() => app.close());

  const login = () => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: signupBody.email, password: PASSWORD } });
  const noContent = (text: string) => {
    assert.doesNotMatch(text, /Contenu-financier-secret|123456|1234,56|1 234/);
  };

  it('stats : foyers, comptes par état, sessions, mails sur 24 h ; aucun contenu', async () => {
    const { stdout } = await cli(['stats']);
    assert.match(stdout, /^espaces\t2$/m);
    assert.match(stdout, /^comptes\t2$/m);
    assert.match(stdout, /^ {2}actifs\t1$/m);
    assert.match(stdout, /^ {2}inscriptions en attente\t1$/m);
    assert.match(stdout, /^sessions ouvertes\t1$/m);
    assert.match(stdout, /^mails envoyés \(24 h\)\t\d+$/m);
    noContent(stdout);
  });

  it('user show, adresse lue sur l’entrée standard : état sans contenu ni adresse', async () => {
    const { stdout } = await cli(['user', 'show', '-'], `${signupBody.email}\n`);
    assert.match(stdout, /^rôle\tadmin$/m);
    assert.match(stdout, /^état\tactif$/m);
    assert.match(stdout, /^adresse validée\toui$/m);
    assert.match(stdout, /^dernière session\t\d{4}-/m);
    assert.match(stdout, /^membres de l’espace\t1$/m);
    assert.match(stdout, /^espace\t[0-9a-f-]{36}$/m);
    assert.doesNotMatch(stdout, /exemple\.test/);
    noContent(stdout);
  });

  const newToken = async (headers: Auth) => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/auth/tokens', headers, payload: { name: 'Script', scope: 'read' } });
    assert.equal(created.statusCode, 201);
    return { authorization: `Bearer ${created.json().token}` };
  };

  it('sessions revoke : sessions et jetons personnels fermés, journal sans donnée personnelle', async () => {
    const before = await app.inject({ url: '/api/v1/auth/me', headers: admin });
    assert.equal(before.statusCode, 200);
    const token = await newToken(admin);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: token })).statusCode, 200);
    const { stdout, stderr } = await cli(['sessions', 'revoke', signupBody.email]);
    assert.match(stdout, /1 session\(s\) et 1 jeton\(s\) fermé\(s\)/);
    const line = JSON.parse(stderr.trim().split('\n').at(-1) as string);
    assert.deepEqual([line.source, line.action, line.sessions, line.tokens], ['cli', 'sessions.revoke', 1, 1]);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: token })).statusCode, 401);
    assert.match(line.account, /^[0-9a-f-]{36}$/);
    assert.doesNotMatch(stderr, /exemple\.test/);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: admin })).statusCode, 401);
  });

  it('user disable puis enable : connexion refusée puis acceptée ; dernier admin désactivable par l’exploitant', async () => {
    const session = await login();
    assert.equal(session.statusCode, 201);
    const token = await newToken({ authorization: `Bearer ${session.json().token}` });
    const { stdout, stderr } = await cli(['user', 'disable', '-'], signupBody.email);
    assert.match(stdout, /1 session\(s\) et 1 jeton\(s\) fermé\(s\)/);
    assert.match(stderr, /"action":"user\.disable".*"tokens":1/);
    assert.equal((await login()).statusCode, 401);
    // Réactiver ne rend pas les jetons : ils sont supprimés, pas suspendus.
    await cli(['user', 'enable', signupBody.email]);
    assert.equal((await app.db.query('SELECT 1 FROM api_token')).rowCount, 0);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: token })).statusCode, 401);
    assert.equal((await login()).statusCode, 201);
  });

  it('user resend sans mails réglés : refus clair, code de sortie 1', async () => {
    await fails(cli(['user', 'resend', signupBody.email]), 1, /Mails non configurés/);
  });

  it('purge : nettoyage immédiat, chiffres par catégorie', async () => {
    const { rows } = await app.db.query('SELECT id FROM app_user WHERE email = $1', [signupBody.email]);
    await app.db.query("INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, 'expiree', now() - interval '1 second')", [rows[0].id]);
    const { stdout, stderr } = await cli(['purge']);
    assert.match(stdout, /^sessions\t1$/m);
    assert.match(stderr, /"action":"purge"/);
  });

  it('erreurs : compte inconnu (1), commande ou nombre d’arguments faux (2)', async () => {
    const identifier = 'inconnu@exemple.test';
    await assert.rejects(cli(['user', 'show', '-'], identifier), (error: { code: number; stderr: string }) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /Aucun compte/);
      assert.ok(!error.stderr.includes(identifier), 'identifiant absent de la sortie d’erreur');
      return true;
    });
    await fails(cli(['user', 'show']), 2, /Usage/);
    await fails(cli(['user', 'efface', 'x']), 2, /Usage/);
  });
});

describe('user resend : le bon mail selon l’état du compte (#55)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let mailer: MemoryMailer;
  let mail: MailService;
  before(async () => {
    app = await testApp();
    mailer = new MemoryMailer();
    mail = new MailService({ db: app.db, mailer, secret: SECRET, publicUrl: PUBLIC_URL, templatesDir: FIXTURE_MAILS });
    await setupAdmin(app);
    await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'attente@exemple.test' } });
    await app.mail?.idle();
  });
  after(() => app.close());

  it('inscription en attente : validation ; adresse validée : mot de passe oublié ; adresse non validée : confirmation', async () => {
    assert.equal((await resendMail(app.db, 'multi', 'attente@exemple.test', mail)).kind, 'verify-email');
    assert.equal(mailer.sent.at(-1)?.to, 'attente@exemple.test');
    assert.equal((await resendMail(app.db, 'multi', signupBody.email, mail)).kind, 'reset-password');
    await app.db.query('UPDATE app_user SET email_verified_at = NULL WHERE email = $1', [signupBody.email]);
    assert.equal((await resendMail(app.db, 'multi', signupBody.email, mail)).kind, 'confirm-email');
    await app.db.query('UPDATE app_user SET disabled_at = now() WHERE email = $1', [signupBody.email]);
    await assert.rejects(resendMail(app.db, 'multi', signupBody.email, mail), /désactivé/);
  });
});
