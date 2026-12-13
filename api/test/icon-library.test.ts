// Bibliothèque d'icônes (#81) : liste figée, recherche locale, téléchargement d'une adresse fixe.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { DEFAULT_ICON_LIBRARY_URL, ICON_LIBRARY_COMMIT, normalizeQuery, parseIconLibraryUrl, searchIcons } from '../src/icon-library.ts';
import { setupAdmin, testApp, type Auth } from './helpers.ts';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 1)]);
const monthly = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' };

describe('bibliothèque d’icônes : liste et recherche (#81)', () => {
  it('liste figée : noms et alias seulement, épinglée sur un commit', () => {
    const raw = readFileSync(new URL('../assets/icon-library.json', import.meta.url), 'utf8');
    const file = JSON.parse(raw);
    assert.deepEqual(Object.keys(file).sort(), ['commit', 'icons', 'license', 'source']);
    assert.equal(file.license, 'Apache-2.0');
    assert.match(ICON_LIBRARY_COMMIT, /^[0-9a-f]{40}$/);
    assert.ok(file.icons.length > 3000);
    assert.ok(!raw.includes('@'), 'aucune adresse de contributeur');
    assert.equal(DEFAULT_ICON_LIBRARY_URL, `https://raw.githubusercontent.com/homarr-labs/dashboard-icons/${ICON_LIBRARY_COMMIT}/png/`);
  });

  it('KALENDE_ICON_LIBRARY : défaut, off, miroir ; le reste est refusé', () => {
    assert.equal(parseIconLibraryUrl(''), DEFAULT_ICON_LIBRARY_URL);
    assert.equal(parseIconLibraryUrl('off'), null);
    assert.equal(parseIconLibraryUrl('https://icons.exemple.test/png/'), 'https://icons.exemple.test/png/');
    for (const bad of ['https://icons.exemple.test/png', 'ftp://x/', 'https://a:b@x.test/', 'https://x.test/?a=1', 'rien']) {
      assert.throws(() => parseIconLibraryUrl(bad), /KALENDE_ICON_LIBRARY/, bad);
    }
  });

  it('recherche : nom exact d’abord, accents, espaces et signes ignorés, 24 au plus', () => {
    assert.equal(normalizeQuery(' Disney+ '), 'disney');
    assert.equal(searchIcons('Netflix')[0], 'netflix');
    assert.ok(searchIcons('disney plus').includes('disney-plus'));
    assert.ok(searchIcons('Spötify').includes('spotify'));
    assert.deepEqual(searchIcons('   '), []);
    assert.ok(searchIcons('a').length <= 24);
  });
});

describe('bibliothèque d’icônes : routes (#81)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let id: string;
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  let reply: () => Response = () => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
  before(async () => {
    const fetcher = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return reply();
    }) as typeof fetch;
    app = await testApp({ iconLibrary: 'https://icons.exemple.test/png/', iconFetch: fetcher, iconMaxBytes: 1024 });
    admin = await setupAdmin(app);
    id = (await app.inject({ method: 'POST', url: '/api/v1/commitments', headers: admin, payload: { name: 'Vidéo', billing: { amountCents: 100, schedule: monthly } } })).json().id;
  });
  after(() => app.close());

  const choose = (name: unknown, target = id, headers: Auth = admin) =>
    app.inject({ method: 'PUT', url: `/api/v1/commitments/${target}/icon/library`, headers, payload: { name } });

  it('meta annonce la bibliothèque ; recherche sans aucun appel extérieur', async () => {
    assert.equal((await app.inject({ url: '/api/v1/meta' })).json().iconLibrary, true);
    const search = await app.inject({ url: '/api/v1/icon-library?q=netflix', headers: admin });
    assert.equal(search.statusCode, 200);
    assert.equal(search.json().results[0].name, 'netflix');
    assert.equal(calls.length, 0);
    assert.equal((await app.inject({ url: '/api/v1/icon-library?q=netflix' })).statusCode, 401);
  });

  it('choix : téléchargé depuis l’adresse fixe, sans redirection, enregistré comme une icône', async () => {
    const response = await choose('netflix');
    assert.equal(response.statusCode, 200, response.body);
    assert.ok(response.json().iconVersion);
    assert.deepEqual(calls.map((c) => c.url), ['https://icons.exemple.test/png/netflix.png']);
    assert.equal(calls[0]?.init?.redirect, 'error');
    const icon = await app.inject({ url: `/api/v1/commitments/${id}/icon`, headers: admin });
    assert.equal(icon.headers['content-type'], 'image/png');
    assert.deepEqual(icon.rawPayload, PNG);
  });

  it('réutilise l’aperçu en cache quand on choisit l’icône', async () => {
    calls.length = 0;
    const preview = await app.inject({ url: '/api/v1/icon-library/disney-plus/preview' });
    assert.equal(preview.statusCode, 200);
    assert.equal((await choose('disney-plus')).statusCode, 200);
    assert.equal(calls.length, 1, 'l’aperçu et le choix partagent un téléchargement');
    const stored = await app.inject({ url: `/api/v1/commitments/${id}/icon`, headers: admin });
    assert.deepEqual(stored.rawPayload, preview.rawPayload);
  });

  it('nom hors liste ou forgé : refusé sans téléchargement', async () => {
    calls.length = 0;
    const unknown = await choose('pas-une-icone-connue');
    assert.equal(unknown.statusCode, 422);
    assert.deepEqual(unknown.json().errors.map((e: { code: string }) => e.code), ['unknown_icon']);
    for (const forged of ['../metadata', 'https://evil.test/x', 'NETFLIX']) assert.equal((await choose(forged)).statusCode, 422, forged);
    assert.equal(calls.length, 0);
  });

  it('abonnement d’un autre foyer : 404, rien téléchargé', async () => {
    calls.length = 0;
    const other = await setupAdmin(app, 'autre@exemple.test', 'Autre');
    assert.equal((await choose('netflix', id, other)).statusCode, 404);
    assert.equal(calls.length, 0);
  });

  it('réponse qui n’est pas une image PNG ou WebP, trop grande ou en erreur : refusée', async () => {
    reply = () => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { status: 200 });
    assert.equal((await choose('spotify')).json().code, 'icon_library_unavailable');
    reply = () => new Response(Buffer.concat([PNG, Buffer.alloc(2048)]), { status: 200 });
    assert.equal((await choose('spotify')).json().code, 'icon_too_large');
    reply = () => new Response('', { status: 404 });
    assert.equal((await choose('spotify')).statusCode, 502);
  });
});

describe('bibliothèque d’icônes désactivée (#81)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
  });
  after(() => app.close());

  it('meta : false ; les deux routes répondent 409 icon_library_disabled', async () => {
    assert.equal((await app.inject({ url: '/api/v1/meta' })).json().iconLibrary, false);
    assert.equal((await app.inject({ url: '/api/v1/icon-library?q=netflix', headers: admin })).json().code, 'icon_library_disabled');
    const id = (await app.inject({ method: 'POST', url: '/api/v1/commitments', headers: admin, payload: { name: 'X', billing: { amountCents: 1, schedule: monthly } } })).json().id;
    const choose = await app.inject({ method: 'PUT', url: `/api/v1/commitments/${id}/icon/library`, headers: admin, payload: { name: 'netflix' } });
    assert.equal(choose.json().code, 'icon_library_disabled');
  });
});
