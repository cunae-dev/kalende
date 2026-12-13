import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

/** @type {{ name: string, id: string, start_url: string, scope: string, display: string, icons: Array<{ src: string, sizes: string, purpose: string }> }} */
const manifest = JSON.parse(readFileSync(new globalThis.URL('../static/manifest.webmanifest', import.meta.url), 'utf8'));

test('manifeste installable (#18) : nom, adresses relatives, affichage autonome', () => {
  assert.equal(manifest.name, 'Kalende');
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
});

test('icônes 192, 512 et maskable présentes, et autorisées par la CSP', () => {
  const sizes = manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`);
  assert.deepEqual(sizes, ['192x192 any', '512x512 any', '512x512 maskable']);
  for (const icon of manifest.icons) assert.ok(existsSync(new globalThis.URL(`../static/${icon.src}`, import.meta.url)), icon.src);
  assert.match(readFileSync(new globalThis.URL('../vite.config.js', import.meta.url), 'utf8'), /'manifest-src': \['self'\]/);
});
