// Mise à jour vers la 0.4 depuis de vraies bases 0.2 et 0.3 : rien de perdu (#59, #60).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { after, before, describe, it } from 'node:test';
import { hashPassword } from '../src/auth.ts';
import { createDb, type Db } from '../src/db.ts';
import { prepareDatabase } from '../src/startup.ts';
import { usernameBase } from '../src/usernames.ts';
import { PASSWORD, testApp } from './helpers.ts';
import { base03, oldBase } from './old-bases.ts';

const run = promisify(execFile);
const CLI = new URL('../src/cli.ts', import.meta.url).pathname;
const cli = (args: string[], mode: string) =>
  run(process.execPath, [CLI, ...args], { env: { ...process.env, KALENDE_MODE: mode } });

const content = async (db: Db) =>
  (
    await db.query(
      `SELECT (SELECT count(*)::int FROM household) AS households, (SELECT count(*)::int FROM app_user) AS users,
              (SELECT count(*)::int FROM recurring_entry) AS entries, (SELECT count(*)::int FROM revision) AS revisions,
              (SELECT count(*)::int FROM app_user WHERE disabled_at IS NOT NULL) AS disabled`,
    )
  ).rows[0];
const accounts = async (db: Db) =>
  (
    await db.query(
      'SELECT id, household_id, email, email_verified_at, display_name, password_hash, role FROM app_user ORDER BY id',
    )
  ).rows;

describe('mise à jour 0.3 → 0.4 du service (app.kalende.fr)', () => {
  let db: Db;
  before(async () => {
    db = await base03();
  });
  after(() => db.end());

  it('sans KALENDE_MODE : refus de démarrer, message clair, rien de modifié', async () => {
    for (const raw of [undefined, '', '  ']) {
      await assert.rejects(prepareDatabase(db, raw), /KALENDE_MODE.*multi.*standalone.*Rien n’a été modifié/s);
    }
    await assert.rejects(cli(['list-users'], ''), (error: { stderr: string }) => /KALENDE_MODE/.test(error.stderr));
    const { rows } = await db.query("SELECT 1 FROM schema_migration WHERE name = '006_comptes.sql'");
    assert.equal(rows.length, 0);
  });

  it('en service : rien de perdu, aucun pseudo créé, seule l’inscription jamais validée est en attente', async () => {
    const before = await content(db);
    const people = await accounts(db);
    assert.equal(await prepareDatabase(db, 'multi'), 'multi');
    assert.deepEqual(await content(db), before);
    assert.deepEqual(await accounts(db), people);
    const { rows } = await db.query('SELECT username, signup_pending, email FROM app_user ORDER BY email');
    assert.deepEqual(rows.filter((r) => r.signup_pending).map((r) => r.email), ['attente@exemple.test']);
    assert.deepEqual(rows.map((r) => r.username).filter(Boolean), ['ninon']);
  });

  it('le compte existant se connecte toujours par son adresse, sans SMTP', async () => {
    const app = await testApp({ db: createDb(process.env.DATABASE_URL), signupOpen: false, mail: null });
    try {
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: 'ninon@exemple.test', password: PASSWORD } });
      assert.equal(response.statusCode, 201, response.body);
      const headers = { authorization: `Bearer ${response.json().token}` };
      assert.deepEqual((await app.inject({ url: '/api/v1/commitments', headers })).json().map((c: { name: string }) => c.name), ['Vidéo']);
    } finally {
      await app.close();
    }
  });

  it('commande reset-password refusée sur le service, même sans la variable', async () => {
    for (const mode of ['multi', '']) {
      await assert.rejects(cli(['reset-password', 'ninon'], mode), (e: { stderr: string }) => /standalone seulement/.test(e.stderr));
    }
  });

  it('les liens envoyés par la 0.3 restent valables ; l’inscription en attente reste bloquée jusque-là', async () => {
    const app = await testApp({ db: createDb(process.env.DATABASE_URL) });
    const login = (identifier: string, password = PASSWORD) =>
      app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier, password } });
    try {
      assert.equal((await login('attente@exemple.test')).json().code, 'email_not_verified');
      const verified = await app.inject({ method: 'POST', url: '/api/v1/auth/verify', payload: { token: 'jeton-validation-0.3', password: PASSWORD } });
      assert.equal(verified.statusCode, 201, verified.body);
      assert.equal((await login('attente@exemple.test')).statusCode, 201);
      const reset = await app.inject({ method: 'POST', url: '/api/v1/auth/password/reset', payload: { token: 'jeton-invitation-0.3', newPassword: 'mot de passe choisi' } });
      assert.equal(reset.statusCode, 204, reset.body);
      assert.equal((await login('invite@exemple.test', 'mot de passe choisi')).statusCode, 201);
    } finally {
      await app.close();
    }
  });
});

describe('mise à jour 0.3 → 0.4 chez soi', () => {
  let db: Db;
  before(async () => {
    db = await base03();
  });
  after(() => db.end());

  it('pseudos attribués aux comptes qui n’en ont pas, sans collision ; les anciens gardés ; rien de perdu', async () => {
    const before = await content(db);
    const people = await accounts(db);
    assert.equal(await prepareDatabase(db, 'standalone'), 'standalone');
    assert.deepEqual(await content(db), before);
    assert.deepEqual(await accounts(db), people);
    const { rows } = await db.query('SELECT username FROM app_user ORDER BY created_at, id');
    assert.deepEqual(rows.map((r) => r.username), ['ninon', 'eloise-dupont', 'al.martin', 'ninon-2', 'invite', 'attente']);
    // Nouveau démarrage : rien ne change, et la base n'est plus une base 0.3.
    assert.equal(await prepareDatabase(db, undefined), 'standalone');
    assert.deepEqual((await db.query('SELECT username FROM app_user ORDER BY created_at, id')).rows, rows);
  });

  it('commandes serveur : liste, mot de passe provisoire, rôle, réactivation', async () => {
    const list = (await cli(['list-users'], 'standalone')).stdout;
    assert.match(list, /eloise-dupont\tÉloïse Dupont\teloise@exemple\.test\tuser\tactif\tMaison/);
    assert.doesNotMatch(list, /Vidéo|1000/);
    const reset = (await cli(['reset-password', 'ninon-2'], 'standalone')).stdout;
    const password = /une seule fois : (\S+)/.exec(reset)?.[1] as string;
    assert.match(password, /^[0-9a-z]{4}(-[0-9a-z]{4}){3}$/);
    const app = await testApp({ db: createDb(process.env.DATABASE_URL), mode: 'standalone', signupOpen: false, mail: null });
    try {
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: 'ninon-2', password } });
      assert.equal(response.json().user.mustChangePassword, true);
    } finally {
      await app.close();
    }
    await assert.rejects(cli(['set-role', 'ninon', 'user'], 'standalone'), (e: { stderr: string }) => /Dernier admin/.test(e.stderr));
    await cli(['set-role', 'al.martin@exemple.test', 'admin'], 'standalone');
    await cli(['set-role', 'ninon', 'user'], 'standalone');
    await db.query("UPDATE app_user SET disabled_at = now() WHERE username = 'ninon'");
    await cli(['enable-user', 'ninon'], 'standalone');
    const { rows } = await db.query("SELECT role, disabled_at FROM app_user WHERE username = 'ninon'");
    assert.deepEqual(rows, [{ role: 'user', disabled_at: null }]);
  });
});

describe('mise à jour 0.2 → 0.4', () => {
  let db: Db;
  before(async () => {
    db = await oldBase(['001_initial.sql'], []);
    await db.query(
      `INSERT INTO household (id, name, currency, timezone) VALUES (1, 'Maison', 'EUR', 'Europe/Paris')`,
    );
    await db.query("INSERT INTO app_user (username, display_name, password_hash, role) VALUES ('ninon', 'Ninon', $1, 'admin')", [
      await hashPassword(PASSWORD),
    ]);
  });
  after(() => db.end());

  it('sans KALENDE_MODE : selfhost, et le compte se connecte avec son pseudo', async () => {
    assert.equal(await prepareDatabase(db, undefined), 'standalone');
    const app = await testApp({ db: createDb(process.env.DATABASE_URL), mode: 'standalone', signupOpen: false, mail: null });
    try {
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: 'ninon', password: PASSWORD } });
      assert.equal(response.statusCode, 201, response.body);
    } finally {
      await app.close();
    }
  });
});

describe('base neuve', () => {
  it('sans KALENDE_MODE : selfhost, sans refus', async () => {
    const db = createDb(process.env.DATABASE_URL);
    try {
      await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
      assert.equal(await prepareDatabase(db, undefined), 'standalone');
    } finally {
      await db.end();
    }
  });
});

describe('pseudo tiré du nom', () => {
  it('accents et symboles retirés, longueur bornée, repli sur l’adresse puis « membre »', () => {
    assert.equal(usernameBase('  Éloïse  D’Arc ! ', null), 'eloise-d-arc');
    assert.equal(usernameBase('..__Jo__..', 'jo.bar@exemple.test'), 'jo.bar');
    assert.equal(usernameBase('李', 'a@exemple.test'), 'membre');
    assert.equal(usernameBase(`${'a'.repeat(39)} bcd`, null), 'a'.repeat(39));
  });
});
