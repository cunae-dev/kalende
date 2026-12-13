// #76 : fichiers du web à empreinte (/_app/immutable/) en cache un an ; le reste toujours revalidé.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { testApp } from './helpers.ts';

describe('cache des fichiers du web (#76)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let webDir: string;
  before(async () => {
    webDir = await mkdtemp(join(tmpdir(), 'kalende-web-'));
    await mkdir(join(webDir, '_app', 'immutable', 'chunks'), { recursive: true });
    await writeFile(join(webDir, 'index.html'), '<!doctype html><title>Kalende</title>');
    await writeFile(join(webDir, '_app', 'version.json'), '{"version":"1"}');
    await writeFile(join(webDir, '_app', 'immutable', 'chunks', 'a1b2c3.js'), 'export {};');
    app = await testApp({ webDir });
  });
  after(async () => {
    await app.close();
    await rm(webDir, { recursive: true, force: true });
  });

  it('/_app/immutable/ : un an, immutable', async () => {
    const response = await app.inject({ url: '/_app/immutable/chunks/a1b2c3.js' });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'public, max-age=31536000, immutable');
  });

  it('page, version et route du web : revalidées à chaque fois', async () => {
    for (const url of ['/', '/index.html', '/_app/version.json']) {
      const response = await app.inject({ url });
      assert.equal(response.statusCode, 200, url);
      assert.equal(response.headers['cache-control'], 'no-cache', url);
    }
    const route = await app.inject({ url: '/parametres', headers: { accept: 'text/html' } });
    assert.equal(route.statusCode, 200);
    assert.equal(route.headers['cache-control'], 'no-cache');
  });

  it('l’API garde no-store', async () => {
    assert.equal((await app.inject({ url: '/api/health' })).headers['cache-control'], 'no-store');
  });
});
