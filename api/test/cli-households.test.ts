// #87 : premier foyer et nouveaux foyers en multi, sans inscription ni mail, par la CLI.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { after, before, describe, it } from 'node:test';
import { createHousehold } from '../src/admin.ts';
import { PASSWORD, PUBLIC_URL, testApp } from './helpers.ts';

const run = promisify(execFile);
const CLI = new URL('../src/cli.ts', import.meta.url).pathname;
const env = { ...process.env, KALENDE_MODE: 'multi', SMTP_HOST: '', KALENDE_PUBLIC_URL: PUBLIC_URL };
const cli = (args: string[], overrides: Record<string, string> = {}) =>
  run(process.execPath, [CLI, ...args], { env: { ...env, ...overrides } });
const fails = (promise: Promise<unknown>, code: number, pattern: RegExp) =>
  assert.rejects(promise, (error: { code: number; stderr: string }) => error.code === code && pattern.test(error.stderr));
const linkOf = (stdout: string) => {
  const match = /https:\/\/app\.exemple\.test\/reinitialiser\?token=([A-Za-z0-9_-]+)/.exec(stdout);
  assert.ok(match, `lien absent : ${stdout}`);
  return match[1] as string;
};

describe('foyers sans mails par la CLI (#87)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  before(async () => {
    app = await testApp();
  });
  after(() => app.close());

  const reset = (token: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/password/reset', payload: { token, newPassword: PASSWORD } });
  const households = async () => (await app.db.query('SELECT count(*)::int AS n FROM household')).rows[0].n as number;

  it('crée le premier foyer et un admin en attente ; le lien vaut 7 jours et ne sert qu’une fois', async () => {
    const { stdout, stderr } = await cli(['household', 'create', 'Association', 'president@exemple.test']);
    const token = linkOf(stdout);
    const { rows } = await app.db.query(
      `SELECT h.name, h.currency, h.timezone, u.role, u.pending_email, u.email, u.password_hash
       FROM household h JOIN app_user u ON u.household_id = h.id`,
    );
    assert.deepEqual(rows, [
      {
        name: 'Association',
        currency: 'EUR',
        timezone: 'Europe/Paris',
        role: 'admin',
        pending_email: 'president@exemple.test',
        email: null,
        password_hash: null,
      },
    ]);
    const ttl = await app.db.query(
      `SELECT round(extract(epoch FROM (expires_at - now())) / 3600)::int AS hours
       FROM email_token WHERE purpose = 'invite' AND used_at IS NULL`,
    );
    assert.equal(ttl.rows[0].hours, 168);

    assert.equal((await reset(token)).statusCode, 204);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'president@exemple.test', password: PASSWORD },
    });
    assert.equal(login.statusCode, 201, login.body);
    assert.equal(login.json().user.role, 'admin');
    const headers = { authorization: `Bearer ${login.json().token}` };
    const referenceNames = async (path: string) => {
      const response = await app.inject({ url: `/api/v1/references/${path}`, headers });
      assert.equal(response.statusCode, 200);
      return response.json().map(({ name }: { name: string }) => name);
    };
    assert.ok((await referenceNames('categories')).includes('Sport'));
    assert.ok((await referenceNames('income-types')).includes('Salaire'));
    assert.deepEqual(await referenceNames('payment-methods'), []);
    assert.equal((await reset(token)).statusCode, 422, 'jeton à usage unique');

    // Journal : action et identifiants internes seulement, jamais le lien ni l'adresse.
    assert.match(stderr, /"action":"household\.create"/);
    assert.doesNotMatch(stderr, /president|reinitialiser|token/i);
  });

  it('adresse déjà invitée ou déjà prise : refus clair, aucun foyer en plus', async () => {
    const before = await households();
    await cli(['household', 'create', 'Autre', 'pending@exemple.test']);
    assert.equal(await households(), before + 1);
    await fails(cli(['household', 'create', 'Doublon', 'pending@exemple.test']), 1, /déjà utilisée/);
    await fails(cli(['household', 'create', 'Doublon', 'president@exemple.test']), 1, /déjà utilisée/);
    assert.equal(await households(), before + 1);
  });

  it('invitation renew : nouveau lien, l’ancien ne marche plus', async () => {
    const first = linkOf((await cli(['household', 'create', 'Renouvellement', 'renew@exemple.test'])).stdout);
    const second = linkOf((await cli(['invitation', 'renew', 'renew@exemple.test'])).stdout);
    assert.notEqual(first, second);
    assert.equal((await reset(first)).statusCode, 422, 'ancien lien annulé');
    assert.equal((await reset(second)).statusCode, 204);
  });

  it('sans KALENDE_PUBLIC_URL : refus avant toute écriture', async () => {
    const before = await households();
    await fails(
      cli(['household', 'create', 'Sans adresse', 'sans-url@exemple.test'], { KALENDE_PUBLIC_URL: '' }),
      1,
      /KALENDE_PUBLIC_URL/,
    );
    assert.equal(await households(), before);
  });

  it('réservé au mode multi ; en standalone, le premier lancement crée le foyer', async () => {
    await assert.rejects(createHousehold(app.db, 'standalone', 'X', 'x@exemple.test'), /multi seulement/);
  });
});
