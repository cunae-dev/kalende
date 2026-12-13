import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiBase, checkServer, normalizeServer, readServer, saveServer } from '../src/lib/server-address.ts';

test('ramène une saisie à l’origine HTTPS du serveur', () => {
  assert.equal(normalizeServer('app.kalende.fr'), 'https://app.kalende.fr');
  assert.equal(normalizeServer('  https://Kalende.Example.org/  '), 'https://kalende.example.org');
  assert.equal(normalizeServer('https://kalende.example.org:8443/api'), 'https://kalende.example.org:8443');
});

test('refuse le HTTP en clair, les chemins et les identifiants dans l’adresse', () => {
  for (const input of ['', 'http://app.kalende.fr', 'ftp://app.kalende.fr', 'https://app.kalende.fr/autre',
    'https://a:b@app.kalende.fr', 'https://app.kalende.fr/?x=1', 'https://', 'pas une adresse']) {
    assert.equal(normalizeServer(input), null, input);
  }
});

test('garde l’adresse choisie et ignore une valeur abîmée', () => {
  /** @type {Map<string, string>} */
  const data = new Map();
  const storage = {
    /** @param {string} key */
    getItem: (key) => data.get(key) ?? null,
    /** @param {string} key @param {string} value */
    setItem: (key, value) => { data.set(key, value); },
    /** @param {string} key */
    removeItem: (key) => { data.delete(key); },
  };
  assert.equal(readServer(storage), '');
  saveServer('https://app.kalende.fr', storage);
  assert.equal(readServer(storage), 'https://app.kalende.fr');
  data.set('kalende.server', 'http://piege.example');
  assert.equal(readServer(storage), '');
});

test('le build web appelle toujours la même origine', () => {
  assert.equal(apiBase(), '');
});

test('reconnaît un serveur Kalende par /api/v1/meta', async () => {
  /** @type {string[]} */
  const urls = [];
  /** @param {unknown} body @param {number} status */
  const reply = (body, status = 200) => /** @type {typeof fetch} */ (async (url) => {
    urls.push(String(url));
    return globalThis.Response.json(body, { status });
  });
  assert.equal(await checkServer('https://app.kalende.fr', reply({ name: 'kalende', version: '0.3.0' })), 'ok');
  assert.equal(urls[0], 'https://app.kalende.fr/api/v1/meta');
  assert.equal(await checkServer('https://x.example', reply({ name: 'autre' })), 'not_kalende');
  assert.equal(await checkServer('https://x.example', reply({}, 404)), 'not_kalende');
  assert.equal(await checkServer('https://x.example', async () => { throw new TypeError('Failed to fetch'); }), 'unreachable');
});
