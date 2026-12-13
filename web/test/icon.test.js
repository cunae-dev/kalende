import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, apiMessage, createApi } from '../src/lib/api.ts';
import { blobUrl, iconType } from '../src/lib/icon.ts';

const urls = () => {
  /** @type {string[]} */
  const log = [];
  return {
    log,
    createObjectURL: () => { log.push('create'); return 'blob:exemple'; },
    revokeObjectURL: (/** @type {string} */ url) => { log.push(`revoke ${url}`); },
  };
};
const tick = () => new Promise((resolve) => globalThis.setImmediate(resolve));

test('l’URL blob est publiée puis libérée une seule fois', async () => {
  const fake = urls();
  /** @type {string[]} */
  const shown = [];
  const release = blobUrl(async () => new globalThis.Blob(['x']), (url) => shown.push(url), fake);
  await tick();
  release();
  release();
  assert.deepEqual(shown, ['blob:exemple']);
  assert.deepEqual(fake.log, ['create', 'revoke blob:exemple']);
});

test('libérée avant la fin du chargement, aucune URL n’est créée ; un échec est sans effet', async () => {
  const fake = urls();
  blobUrl(async () => new globalThis.Blob(['x']), () => assert.fail('publiée'), fake)();
  blobUrl(async () => { throw new Error('404'); }, () => assert.fail('publiée'), fake);
  await tick();
  assert.deepEqual(fake.log, []);
});

test('type annoncé : celui du fichier, sinon son extension', () => {
  assert.equal(iconType({ type: 'image/png', name: 'a.jpg' }), 'image/png');
  assert.equal(iconType({ type: '', name: 'Logo.AVIF' }), 'image/avif');
  assert.equal(iconType({ type: '', name: 'logo' }), 'application/octet-stream');
});

test('envoi brut avec son type, lecture avec le jeton, retrait', async () => {
  /** @type {Array<{ url: string, init: RequestInit }>} */
  const requests = [];
  const client = createApi({
    token: 'jeton-exemple',
    fetcher: async (url, init) => {
      requests.push({ url, init });
      return globalThis.Response.json({ id: 'a' });
    },
  });
  const file = new globalThis.Blob(['x']);
  await client.setIcon('a', file, 'image/webp');
  await client.icon('a');
  await client.deleteIcon('a');
  assert.deepEqual(requests.map(({ url, init }) => [url, init.method ?? 'GET']), [
    ['/api/v1/commitments/a/icon', 'PUT'], ['/api/v1/commitments/a/icon', 'GET'], ['/api/v1/commitments/a/icon', 'DELETE'],
  ]);
  assert.equal(requests[0].init.body, file);
  assert.equal(new globalThis.Headers(requests[0].init.headers).get('Content-Type'), 'image/webp');
  for (const { init } of requests) {
    assert.equal(new globalThis.Headers(init.headers).get('Authorization'), 'Bearer jeton-exemple');
  }
});

test('messages des refus du serveur', () => {
  assert.match(apiMessage(new ApiError(413, 'icon_too_large'), ''), /trop lourde/);
  assert.match(apiMessage(new ApiError(415, 'unsupported_icon_type'), ''), /PNG, JPEG, WebP ou AVIF/);
  assert.match(apiMessage(new ApiError(422, 'invalid_icon'), ''), /image valide/);
});

test('bibliothèque d’icônes (#81) : recherche encodée, choix par nom seul', async () => {
  /** @type {Array<{ url: string, init: RequestInit }>} */
  const requests = [];
  const client = createApi({
    token: 'jeton-exemple',
    fetcher: async (url, init) => {
      requests.push({ url, init });
      return globalThis.Response.json(url.includes('icon-library') ? { results: [{ name: 'netflix' }] } : { id: 'a' });
    },
  });
  assert.deepEqual(await client.searchIcons('apple tv+'), { results: [{ name: 'netflix' }] });
  await client.setIconFromLibrary('a', 'netflix');
  assert.deepEqual(requests.map(({ url, init }) => [url, init.method ?? 'GET']), [
    ['/api/v1/icon-library?q=apple+tv%2B', 'GET'], ['/api/v1/commitments/a/icon/library', 'PUT'],
  ]);
  assert.deepEqual(JSON.parse(String(requests[1].init.body)), { name: 'netflix' });
});

test('messages de la bibliothèque d’icônes et de la démo', () => {
  assert.match(apiMessage(new ApiError(409, 'icon_library_disabled'), ''), /désactivée/);
  assert.match(apiMessage(new ApiError(502, 'icon_library_unavailable'), ''), /pas pu être récupérée/);
  assert.match(apiMessage(new ApiError(413, 'icon_too_large'), ''), /icône est trop lourde/);
  const unknown = new ApiError(422, 'validation_failed', [{ field: '/name', message: 'icône inconnue', code: 'unknown_icon' }]);
  assert.match(apiMessage(unknown, ''), /pas dans la bibliothèque/);
  assert.match(apiMessage(new ApiError(403, 'demo_mode'), ''), /démo/);
});
