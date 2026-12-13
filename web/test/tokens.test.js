import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expiryFromChoice, tokenExpired } from '../src/lib/tokens.ts';

const now = new Date('2026-12-01T10:00:00.000Z');

test('expiration : 30, 90 ou 365 jours plus tard, ou jamais', () => {
  assert.equal(expiryFromChoice('30', now), '2026-12-31T10:00:00.000Z');
  assert.equal(expiryFromChoice('90', now), '2027-03-01T10:00:00.000Z');
  assert.equal(expiryFromChoice('365', now), '2027-12-01T10:00:00.000Z');
  assert.equal(expiryFromChoice('never', now), null);
});

test('jeton expiré : date passée ou atteinte ; sans date, jamais expiré', () => {
  assert.equal(tokenExpired({ expiresAt: '2026-11-30T10:00:00.000Z' }, now), true);
  assert.equal(tokenExpired({ expiresAt: '2026-12-01T10:00:00.000Z' }, now), true);
  assert.equal(tokenExpired({ expiresAt: '2027-01-01T00:00:00.000Z' }, now), false);
  assert.equal(tokenExpired({ expiresAt: null }, now), false);
});
