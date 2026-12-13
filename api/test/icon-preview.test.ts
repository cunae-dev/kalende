// Aperçu d'une icône de la bibliothèque (#93) : source fixe, liste figée, taille plafonnée, cache.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { IconPreviewCache, IconPreviews } from '../src/icon-library.ts';
import { testApp } from './helpers.ts';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 1)]);
const BASE = 'https://icons.exemple.test/png/';

describe('aperçu d’icône : route (#93)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  let reply: () => Response = () => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
  let fetcher: typeof fetch;

  before(async () => {
    fetcher = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const response = reply();
      // Comme fetch avec redirect: 'error' : une redirection rejette au lieu d'être suivie.
      if (response.status >= 300 && response.status < 400) throw new TypeError('redirection refusée');
      return response;
    }) as typeof fetch;
    app = await testApp({ iconLibrary: BASE, iconFetch: fetcher, iconMaxBytes: 1024 });
  });
  after(() => app.close());

  const preview = (name: string, headers: Record<string, string> = {}) =>
    app.inject({ url: `/api/v1/icon-library/${name}/preview`, headers });

  it('nom connu : image de l’adresse fixe, sans redirection, cache publique et ETag', async () => {
    calls.length = 0;
    const response = await preview('netflix');
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['content-type'], 'image/png');
    assert.deepEqual(response.rawPayload, PNG);
    assert.equal(response.headers['cache-control'], 'public, max-age=86400');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.match(String(response.headers['content-security-policy']), /default-src 'none'/);
    assert.match(String(response.headers['etag']), /^"[0-9a-f]{64}"$/);
    assert.deepEqual(calls.map((c) => c.url), [`${BASE}netflix.png`]);
    assert.equal(calls[0]?.init?.redirect, 'error');

    // Deuxième appel : servi par le cache du serveur, sans nouvel appel extérieur.
    assert.equal((await preview('netflix')).statusCode, 200);
    assert.equal(calls.length, 1);

    const unchanged = await preview('netflix', { 'if-none-match': String(response.headers['etag']) });
    assert.equal(unchanged.statusCode, 304);
    assert.equal(unchanged.rawPayload.length, 0);
    assert.equal(calls.length, 1);
  });

  it('nom inconnu : 404, rien téléchargé', async () => {
    calls.length = 0;
    const response = await preview('pas-une-icone-connue');
    assert.equal(response.statusCode, 404);
    assert.equal(response.json().code, 'not_found');
    assert.equal(calls.length, 0);
  });

  it('adresse ou nom forgé : 404, aucune autre source', async () => {
    calls.length = 0;
    const forged = [
      'NETFLIX',
      'netflix.png',
      '..%2Fnetflix',
      'https%3A%2F%2Fevil.test%2Fnetflix',
      'http%3A%2F%2Fevil.test',
      'https://evil.test/netflix',
      '..%2F..%2Fspotify',
    ];
    for (const name of forged) {
      const response = await app.inject({ url: `/api/v1/icon-library/${name}/preview` });
      assert.equal(response.statusCode, 404, name);
    }
    assert.equal(calls.length, 0);
  });

  it('taille maximale : refusée sur Content-Length ou pendant la lecture', async () => {
    calls.length = 0;
    reply = () =>
      ({
        ok: true,
        headers: new Headers({ 'content-length': '2048' }),
        body: new Blob([PNG]).stream(),
      }) as unknown as Response;
    const tooLarge = await preview('youtube');
    assert.equal(tooLarge.statusCode, 413);
    assert.equal(tooLarge.json().code, 'icon_too_large');

    reply = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(1024));
            controller.enqueue(new Uint8Array(1024));
            controller.close();
          },
        }),
        { status: 200 },
      );
    assert.equal((await preview('github')).statusCode, 413);
    assert.equal(calls.length, 2);
  });

  it('contenu qui n’est pas PNG ou WebP, redirection : 502, rien de gardé', async () => {
    calls.length = 0;
    reply = () => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { status: 200 });
    assert.equal((await preview('gitlab')).statusCode, 502);
    assert.equal((await preview('gitlab')).json().code, 'icon_library_unavailable');

    // L'échec n'est pas mis en cache : le contenu suivant est bien retéléchargé puis servi.
    reply = () => new Response(PNG, { status: 200 });
    assert.equal((await preview('gitlab')).statusCode, 200);
    assert.equal(calls.length, 3);

    reply = () => new Response(null, { status: 302, headers: { location: 'https://evil.test/x.png' } });
    assert.equal((await preview('notion')).statusCode, 502);
  });

  it('bibliothèque désactivée : 409, aucun téléchargement', async () => {
    const off = await testApp();
    try {
      const response = await off.inject({ url: '/api/v1/icon-library/netflix/preview' });
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().code, 'icon_library_disabled');
    } finally {
      await off.close();
    }
  });
});

describe('aperçu d’icône : cache et appels simultanés (#93)', () => {
  it('expire après le délai et reste borné en nombre', () => {
    let now = 0;
    const cache = new IconPreviewCache({ ttlMs: 1000, maxEntries: 2, now: () => now });
    const image = (name: string) => ({ data: Buffer.from(name), contentType: 'image/png' as const, etag: `"${name}"` });
    cache.set('a', image('a'));
    cache.set('b', image('b'));
    assert.equal(cache.get('a')?.etag, '"a"');
    now = 999;
    assert.equal(cache.get('a')?.etag, '"a"');
    now = 1000;
    assert.equal(cache.get('a'), null);

    cache.set('c', image('c'));
    cache.set('d', image('d'));
    assert.equal(cache.size, 2);
    assert.equal(cache.get('b'), null, 'la plus ancienne est évincée');

    now = 3000;
    for (const name of ['a', 'b', 'c', 'd']) assert.equal(cache.get(name), null, 'tout a expiré');
  });

  it('ne garde pas une image plus grosse que le cache et respecte la limite en octets', () => {
    const cache = new IconPreviewCache({ maxBytes: 3, maxEntries: 10 });
    const image = (data: string) => ({ data: Buffer.from(data), contentType: 'image/png' as const, etag: `"${data}"` });
    cache.set('trop', image('12345'));
    assert.equal(cache.get('trop'), null);
    cache.set('a', image('12'));
    cache.set('b', image('34'));
    assert.equal(cache.size, 1);
    assert.equal(cache.get('a'), null);
    assert.equal(cache.get('b')?.etag, '"34"');
  });

  it('deux demandes simultanées du même nom : un seul téléchargement', async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    let count = 0;
    const fetcher = (() => {
      count += 1;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    }) as unknown as typeof fetch;
    const previews = new IconPreviews({ base: BASE, maxBytes: 1024, fetcher });
    const first = previews.get('netflix');
    const second = previews.get('netflix');
    resolveFetch?.(new Response(PNG, { status: 200 }));
    const [a, b] = await Promise.all([first, second]);
    assert.equal(count, 1);
    assert.equal(a.etag, b.etag);
    assert.deepEqual(a.data, PNG);
  });
});
