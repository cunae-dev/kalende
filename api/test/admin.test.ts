import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { after, before, describe, it } from 'node:test';
import { setEmail } from '../src/admin.ts';
import { hashPassword } from '../src/auth.ts';
import { PASSWORD, setupAdmin, testApp } from './helpers.ts';

const run = promisify(execFile);
const CLI = new URL('../src/cli.ts', import.meta.url).pathname;

// Compte d'app.kalende.fr migré de la 0.2 : nom d'utilisateur, pas d'adresse.
describe('commande set-email', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  before(async () => {
    app = await testApp();
    await setupAdmin(app, 'autre@exemple.test', 'Autre');
    await app.db.query(
      `INSERT INTO app_user (household_id, username, display_name, password_hash, role)
       SELECT id, 'ninon', 'Ninon', $1, 'admin' FROM household LIMIT 1`,
      [await hashPassword(PASSWORD)],
    );
  });
  after(() => app.close());

  const login = (email: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: email, password: PASSWORD } });

  it('attribue l’adresse, validée : le compte se connecte avec son mot de passe actuel', async () => {
    assert.equal((await login('ninon@exemple.test')).statusCode, 401);
    await setEmail(app.db, 'Ninon', ' ninon@exemple.test ');
    const response = await login('ninon@exemple.test');
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().user.emailVerified, true);
    assert.equal(response.json().user.role, 'admin');
  });

  it('refuse un nom inconnu, une adresse invalide ou déjà prise', async () => {
    await assert.rejects(setEmail(app.db, 'personne', 'x@exemple.test'), /Aucun compte/);
    await assert.rejects(setEmail(app.db, 'ninon', 'pas-une-adresse'), /invalide/);
    await assert.rejects(setEmail(app.db, 'ninon', 'AUTRE@exemple.test'), /déjà utilisée/);
  });

  it('en ligne de commande : adresse lue sur l’entrée standard ; usage affiché sans arguments', async () => {
    const child = run(process.execPath, [CLI, 'set-email', 'ninon', '-'], { env: { ...process.env, KALENDE_MODE: 'multi' } });
    child.child.stdin?.end('ninon.nouveau@exemple.test\n');
    const { stdout, stderr } = await child;
    const { rows } = await app.db.query<{ id: string }>("SELECT id FROM app_user WHERE username = 'ninon'");
    const event = JSON.parse(stderr.trim());
    assert.equal(event.action, 'user.set-email');
    assert.equal(event.account, rows[0]?.id);
    assert.doesNotMatch(stderr, /ninon|exemple/i);
    assert.match(stdout, /Adresse attribuée au compte « ninon »/);
    assert.doesNotMatch(stdout, /nouveau@/);
    assert.equal((await login('ninon.nouveau@exemple.test')).statusCode, 201);
    await assert.rejects(run(process.execPath, [CLI], { env: { ...process.env, KALENDE_MODE: 'multi' } }), (error: { code: number; stderr: string }) =>
      error.code === 2 && /Usage/.test(error.stderr),
    );
    await assert.rejects(run(process.execPath, [CLI, 'set-email', 'personne', 'x@exemple.test'], { env: { ...process.env, KALENDE_MODE: 'multi' } }), (error: { code: number; stderr: string }) =>
      error.code === 1 && /Aucun compte/.test(error.stderr),
    );
  });
});
