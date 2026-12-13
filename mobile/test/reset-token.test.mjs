import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractResetToken } from '../src/reset-token.ts';

test('extractResetToken lit un lien complet, un fragment ?token= ou un jeton brut', () => {
  assert.equal(extractResetToken('https://app.kalende.fr/reinitialiser?token=abc-123_XYZ'), 'abc-123_XYZ');
  assert.equal(extractResetToken('  https://kalende.example.org/?foo=1&token=tok999&bar=2  '), 'tok999');
  assert.equal(extractResetToken('?token=frag42'), 'frag42');
  assert.equal(extractResetToken('  raw-token-value  '), 'raw-token-value');
  assert.equal(extractResetToken('   '), '');
});
