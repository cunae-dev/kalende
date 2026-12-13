// #56 : identifiant de requête (en-tête, erreurs, journal) et LOG_LEVEL, sans donnée personnelle.
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { loggerOptions, parseLogLevel } from '../src/log-level.ts';
import { PASSWORD, setupAdmin, signupBody, testApp, type Auth } from './helpers.ts';

describe('LOG_LEVEL (#56)', () => {
  it('info par défaut ; niveaux reconnus ; le reste refusé au démarrage', () => {
    assert.equal(parseLogLevel(undefined), 'info');
    assert.equal(parseLogLevel(' DEBUG '), 'debug');
    for (const level of ['fatal', 'error', 'warn', 'trace']) assert.equal(parseLogLevel(level), level);
    assert.throws(() => parseLogLevel('verbose'), /LOG_LEVEL=verbose refusé/);
  });
});

describe('identifiant de requête et journal en debug (#56)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  const lines: Record<string, unknown>[] = [];
  const raw: string[] = [];
  before(async () => {
    const stream = new Writable({
      write: (chunk, _encoding, done) => {
        for (const line of String(chunk).split('\n').filter(Boolean)) {
          raw.push(line);
          lines.push(JSON.parse(line));
        }
        done();
      },
    });
    app = await testApp({ logger: loggerOptions('debug', stream) });
    admin = await setupAdmin(app);
  });
  after(() => app.close());

  it('chaque réponse porte X-Request-Id (16 caractères) ; un identifiant envoyé par le client est ignoré', async () => {
    const a = await app.inject({ url: '/api/health', headers: { 'x-request-id': 'du-client', 'request-id': 'du-client' } });
    const b = await app.inject({ url: '/api/health' });
    assert.match(String(a.headers['x-request-id']), /^[0-9a-f]{16}$/);
    assert.notEqual(a.headers['x-request-id'], b.headers['x-request-id']);
    assert.ok(!raw.some((line) => line.includes('du-client')));
  });

  it('erreurs problem+json : requestId égal à l’en-tête (401, 404, 422)', async () => {
    for (const response of [
      await app.inject({ url: '/api/v1/household' }),
      await app.inject({ url: '/api/v1/inconnue', headers: admin }),
      await app.inject({ method: 'POST', url: '/api/v1/commitments', headers: admin, payload: { name: '' } }),
    ]) {
      assert.equal(response.headers['content-type'], 'application/problem+json; charset=utf-8');
      assert.equal(response.json().requestId, response.headers['x-request-id']);
    }
  });

  it('chaque ligne de journal de la requête porte son identifiant', async () => {
    const response = await app.inject({ url: '/api/v1/inconnue', headers: admin });
    const id = response.headers['x-request-id'];
    const mine = lines.filter((line) => line.reqId === id);
    assert.ok(mine.length >= 2, JSON.stringify(mine));
    assert.ok(mine.some((line) => line.msg === 'incoming request'));
    assert.ok(mine.some((line) => line.msg === 'request completed'));
  });

  it('en debug : ni adresse, ni nom, ni mot de passe, ni jeton, ni paramètre d’URL', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: signupBody.email, password: PASSWORD } });
    const token = login.json().token as string;
    await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: 'inconnu-secret@exemple.test', password: 'mauvais-secret' } });
    await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { name: 'Foyer-tres-prive' } });
    await app.inject({ url: '/api/v1/occurrences?from=2027-01-01&to=2027-01-31&secret=parametre-prive', headers: admin });
    await app.inject({ method: 'POST', url: '/api/v1/auth/verify', payload: { token: 'jeton-de-lien-prive', password: PASSWORD } });
    await app.mail?.idle();
    const text = raw.join('\n');
    for (const secret of [signupBody.email, 'inconnu-secret', PASSWORD, 'mauvais-secret', token, admin.authorization, 'Foyer-tres-prive', 'parametre-prive', 'jeton-de-lien-prive', signupBody.displayName === 'Admin' ? 'xx-aucun' : signupBody.displayName]) {
      assert.ok(!text.includes(secret), `trouvé dans le journal : ${secret}`);
    }
    // Le refus est retrouvable par son identifiant : code et champs, sans valeur.
    const refused = lines.find((line) => line.level === 20 && line.msg === 'requête refusée' && line.code === 'validation_failed');
    assert.ok(refused, 'refus journalisé en debug');
    assert.ok(Array.isArray(refused.fields));
  });
});

it('journal interne : conserve le code de l’erreur et écarte les données du pilote', async () => {
  const logged: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, done) { logged.push(String(chunk)); done(); } });
  const app = await testApp({ logger: loggerOptions('error', stream) });
  try {
    const headers = await setupAdmin(app);
    const original = app.db.query.bind(app.db);
    app.db.query = ((sql: string, ...args: unknown[]) => {
      if (sql === 'SELECT * FROM household WHERE id = $1') {
        return Promise.reject(Object.assign(new Error('identifiant synthétique du pilote'), { code: 'XX000' }));
      }
      return Reflect.apply(original, app.db, [sql, ...args]);
    }) as typeof app.db.query;
    const response = await app.inject({ url: '/api/v1/household', headers });
    assert.equal(response.statusCode, 500);
    assert.equal(response.json().code, 'internal_error');
    assert.match(logged.join(''), /XX000/);
    assert.doesNotMatch(logged.join(''), /identifiant synthétique du pilote/);
  } finally {
    await app.close();
  }
});

it('journal PostgreSQL : garde le type et les lignes de pile sans l’adresse du message ni du détail', async () => {
  const logged: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, done) { logged.push(String(chunk)); done(); } });
  const app = await testApp({ logger: loggerOptions('error', stream) });
  try {
    const headers = await setupAdmin(app);
    const original = app.db.query.bind(app.db);
    app.db.query = ((sql: string, ...args: unknown[]) => {
      if (sql === 'SELECT * FROM household WHERE id = $1') {
        return original(`DO $$
          BEGIN
            RAISE EXCEPTION USING ERRCODE = 'XX000',
              MESSAGE = E'Adresse synthétique : pannes@example.test\\n    at pannes@example.test',
              DETAIL = 'Adresse du détail : pannes@example.test';
          END $$`);
      }
      return Reflect.apply(original, app.db, [sql, ...args]);
    }) as typeof app.db.query;
    const response = await app.inject({ url: '/api/v1/household', headers });
    assert.equal(response.statusCode, 500);
    assert.equal(response.json().code, 'internal_error');
    const text = logged.join('');
    assert.ok(!text.includes('pannes@example.test'), 'adresse absente du journal');
    assert.doesNotMatch(text, /Adresse synthétique|Adresse du détail/);
    const lines: { msg: string; err?: { type: string; code: string; stack: string } }[] =
      text.trim().split('\n').map((line) => JSON.parse(line));
    const err = lines.find((line) => line.msg === 'erreur interne')?.err;
    assert.equal(err?.code, 'XX000');
    assert.equal(err?.type, 'error');
    assert.match(err?.stack ?? '', /^ {4}at /);
    assert.match(err?.stack ?? '', /getHousehold/);
  } finally {
    await app.close();
  }
});
