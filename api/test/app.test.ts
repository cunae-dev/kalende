import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { testApp } from './helpers.ts';

describe('API sans web', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  before(async () => {
    app = await testApp();
    app.get('/api/boom', async () => {
      throw new Error('détail interne');
    });
  });
  after(() => app.close());

  it('répond sur /api/health', async () => {
    const response = await app.inject('/api/health');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { status: 'ok' });
  });

  it('renvoie un 404 au format problem+json', async () => {
    const response = await app.inject({ url: '/inconnu', headers: { accept: 'text/html' } });
    assert.equal(response.statusCode, 404);
    assert.match(response.headers['content-type'] as string, /^application\/problem\+json/);
    assert.equal(response.json().code, 'not_found');
  });

  it("ne divulgue pas le détail d'une erreur interne", async () => {
    const response = await app.inject('/api/boom');
    assert.equal(response.statusCode, 500);
    assert.equal(response.json().code, 'internal_error');
    assert.doesNotMatch(response.body, /détail interne/);
  });
});

describe('API avec web statique', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let webDir: string;
  before(async () => {
    webDir = await mkdtemp(join(tmpdir(), 'kalende-web-'));
    await writeFile(join(webDir, 'index.html'), '<!doctype html><title>Kalende</title>');
    app = await testApp({ webDir });
  });
  after(async () => {
    await app.close();
    await rm(webDir, { recursive: true, force: true });
  });

  const page = (url: string) => app.inject({ url, headers: { accept: 'text/html' } });

  it('sert index.html à la racine et sur une route du web', async () => {
    for (const url of ['/', '/abonnements?mois=2027-01']) {
      const response = await page(url);
      assert.equal(response.statusCode, 200, url);
      assert.match(response.body, /Kalende/);
    }
  });

  it("garde un 404 pour l'API et les fichiers absents", async () => {
    assert.equal((await page('/api/inconnu')).statusCode, 404);
    assert.equal((await app.inject('/_app/absent.js')).statusCode, 404);
  });
});
