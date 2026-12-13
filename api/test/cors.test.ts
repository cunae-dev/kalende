import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseCorsOrigins } from '../src/cors.ts';
import { PASSWORD, setupAdmin, testApp } from './helpers.ts';

const ANDROID = 'https://localhost';
const IOS = 'capacitor://localhost';

describe('CORS_ORIGINS : lecture de la variable', () => {
  it('vide par défaut', () => {
    for (const value of [undefined, '', ' , ']) assert.deepEqual(parseCorsOrigins(value), []);
  });

  it('liste d’origines', () => {
    assert.deepEqual(parseCorsOrigins(`${ANDROID}, ${IOS}`), [ANDROID, IOS]);
    assert.deepEqual(parseCorsOrigins('http://localhost:5173'), ['http://localhost:5173']);
  });

  it('refuse *, un chemin, une barre finale, un texte quelconque', () => {
    for (const value of ['*', 'https://localhost/', 'https://localhost/app', 'localhost', 'https://a@localhost']) {
      assert.throws(() => parseCorsOrigins(value), /CORS_ORIGINS/, value);
    }
  });
});

describe('CORS désactivé (défaut)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  before(async () => {
    app = await testApp();
  });
  after(() => app.close());

  it('aucun en-tête CORS, la vérification préalable n’aboutit pas', async () => {
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/auth/login',
      headers: { origin: ANDROID, 'access-control-request-method': 'POST' },
    });
    assert.notEqual(preflight.statusCode, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], undefined);
    const meta = await app.inject({ url: '/api/v1/meta', headers: { origin: ANDROID } });
    assert.equal(meta.statusCode, 200);
    assert.equal(meta.headers['access-control-allow-origin'], undefined);
  });
});

describe('CORS activé pour les origines Capacitor', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let webDir: string;
  before(async () => {
    webDir = await mkdtemp(join(tmpdir(), 'kalende-web-'));
    await writeFile(join(webDir, 'index.html'), '<!doctype html><title>Kalende</title>');
    app = await testApp({ webDir, corsOrigins: [ANDROID, IOS], loginRateLimit: { max: 2, timeWindow: '1 minute' } });
    await setupAdmin(app);
  });
  after(async () => {
    await app.close();
    await rm(webDir, { recursive: true, force: true });
  });

  const preflight = (origin: string, url = '/api/v1/auth/login') =>
    app.inject({
      method: 'OPTIONS',
      url,
      headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    });

  for (const origin of [ANDROID, IOS]) {
    it(`vérification préalable depuis ${origin} : 204, origine renvoyée, méthodes et en-têtes`, async () => {
      const response = await preflight(origin);
      assert.equal(response.statusCode, 204);
      assert.equal(response.headers['access-control-allow-origin'], origin);
      assert.equal(response.headers['access-control-allow-methods'], 'GET, POST, PUT, PATCH, DELETE');
      assert.equal(response.headers['access-control-allow-headers'], 'Authorization, Content-Type, Accept');
      assert.equal(response.headers['access-control-allow-credentials'], undefined);
      assert.match(String(response.headers.vary), /Origin/);
    });
  }

  it('la vérification préalable passe sans jeton, sur une route protégée', async () => {
    const response = await preflight(ANDROID, '/api/v1/commitments');
    assert.equal(response.statusCode, 204);
  });

  it('connexion depuis l’app : 201 avec l’origine, Retry-After exposé, pas de cookie autorisé', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ANDROID },
      payload: { identifier: 'admin@exemple.test', password: PASSWORD },
    });
    assert.equal(response.statusCode, 201);
    assert.equal(response.headers['access-control-allow-origin'], ANDROID);
    assert.equal(response.headers['access-control-expose-headers'], 'Retry-After, X-Request-Id');
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });

  it('les erreurs (401, 429) portent aussi les en-têtes CORS, lisibles par l’app', async () => {
    const unauthorized = await app.inject({ url: '/api/v1/commitments', headers: { origin: IOS } });
    assert.equal(unauthorized.statusCode, 401);
    assert.equal(unauthorized.headers['access-control-allow-origin'], IOS);
    let limited;
    for (let i = 0; i < 4; i += 1) {
      limited = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: '203.0.113.9',
        headers: { origin: ANDROID },
        payload: { identifier: 'admin@exemple.test', password: 'mauvais mot de passe' },
      });
    }
    assert.equal(limited?.statusCode, 429);
    assert.equal(limited?.headers['access-control-allow-origin'], ANDROID);
    assert.ok(limited?.headers['retry-after']);
  });

  it('origine non autorisée : aucun en-tête CORS, pas de 204', async () => {
    const response = await preflight('https://exemple.test');
    assert.notEqual(response.statusCode, 204);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    const get = await app.inject({ url: '/api/v1/meta', headers: { origin: 'https://exemple.test' } });
    assert.equal(get.headers['access-control-allow-origin'], undefined);
    assert.match(String(get.headers.vary), /Origin/);
  });

  it('hors de /api : aucun en-tête CORS (pages du web)', async () => {
    const page = await app.inject({ url: '/', headers: { origin: ANDROID, accept: 'text/html' } });
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers['access-control-allow-origin'], undefined);
  });
});
