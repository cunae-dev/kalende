import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isPlausibleEmail, trimTrailingSlashes } from '../src/text.ts';

describe('vérifications de texte sans expression régulière lente (#53)', () => {
  it('retire les barres obliques finales seulement', () => {
    assert.equal(trimTrailingSlashes('https://app.kalende.fr///'), 'https://app.kalende.fr');
    assert.equal(trimTrailingSlashes('https://app.kalende.fr'), 'https://app.kalende.fr');
    assert.equal(trimTrailingSlashes('///'), '');
  });

  it('adresse plausible', () => {
    for (const ok of ['a@b.fr', 'ninon.x+kalende@sous.domaine.fr']) assert.ok(isPlausibleEmail(ok), ok);
    for (const ko of ['', 'a', 'a@b', '@b.fr', 'a@.fr', 'a@b.', 'a@@b.fr', 'a@b@c.fr', 'a b@c.fr', `${'a'.repeat(250)}@b.fr`]) {
      assert.ok(!isPlausibleEmail(ko), ko);
    }
  });

  it('temps linéaire sur une entrée hostile', () => {
    const hostile = `${'a'.repeat(100_000)}@${'a.'.repeat(50_000)}`;
    const start = performance.now();
    isPlausibleEmail(hostile);
    trimTrailingSlashes(`x${'/'.repeat(100_000)}y`);
    assert.ok(performance.now() - start < 100);
  });
});
