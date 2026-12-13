import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildWebhookInput, formatWebhookTime, generateWebhookSecret, validateWebhookUrl, webhookDirty,
} from '../src/lib/webhook.ts';

test('generateWebhookSecret produit 64 caractères hexadécimaux aléatoires', () => {
  const first = generateWebhookSecret();
  const second = generateWebhookSecret();
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.match(second, /^[0-9a-f]{64}$/);
  assert.notEqual(first, second);

  const deterministic = generateWebhookSecret(4, {
    getRandomValues(array) {
      array.set([0, 15, 16, 255]);
      return array;
    },
  });
  assert.equal(deterministic, '000f10ff');

  assert.throws(() => generateWebhookSecret(32, /** @type {any} */ ({})), /indisponible/);
});

test('validateWebhookUrl vérifie HTTPS port 443 sans identifiants ni fragment', () => {
  assert.equal(validateWebhookUrl('https://hooks.example.org/a?b=1'), null);
  assert.equal(validateWebhookUrl('  https://hooks.example.org:443/hook  '), null);
  assert.equal(validateWebhookUrl('   '), 'required');
  assert.equal(validateWebhookUrl('http://hooks.example.org/hook'), 'https');
  assert.equal(validateWebhookUrl('pas une url'), 'https');
  assert.equal(validateWebhookUrl('https://user:pass@hooks.example.org/hook'), 'credentials');
  assert.equal(validateWebhookUrl('https://hooks.example.org/hook#sec'), 'fragment');
  assert.equal(validateWebhookUrl('https://hooks.example.org:8443/hook'), 'port');
  assert.equal(validateWebhookUrl(`https://hooks.example.org/${'a'.repeat(2040)}`), 'tooLong');
});

test('buildWebhookInput gère la conservation, le remplacement et le retrait du secret', () => {
  const base = {
    url: '  https://hooks.example.org/kalende  ',
    active: true,
    dueSoon: true,
    limitExceeded: false,
  };

  assert.deepEqual(buildWebhookInput({ ...base, secret: '   ', clearSecret: false }), {
    url: 'https://hooks.example.org/kalende',
    active: true,
    events: { dueSoon: true, limitExceeded: false },
  });

  assert.deepEqual(buildWebhookInput({ ...base, secret: '  abc123  ', clearSecret: false }), {
    url: 'https://hooks.example.org/kalende',
    active: true,
    events: { dueSoon: true, limitExceeded: false },
    secret: 'abc123',
  });

  assert.deepEqual(buildWebhookInput({ ...base, secret: 'ignored', clearSecret: true }), {
    url: 'https://hooks.example.org/kalende',
    active: true,
    events: { dueSoon: true, limitExceeded: false },
    secret: null,
  });
});

test('webhookDirty détecte toute modification non enregistrée', () => {
  const empty = { url: '', active: true, dueSoon: true, limitExceeded: true, secret: '', clearSecret: false };
  assert.equal(webhookDirty(null, empty), false);
  assert.equal(webhookDirty(null, { ...empty, url: 'https://hooks.example.org' }), true);
  assert.equal(webhookDirty(null, { ...empty, secret: 'abc' }), true);

  const saved = {
    url: 'https://hooks.example.org/hook',
    active: true,
    events: { dueSoon: true, limitExceeded: false },
    hasSecret: true,
    lastStatus: null,
  };
  const aligned = { url: 'https://hooks.example.org/hook', active: true, dueSoon: true, limitExceeded: false, secret: '', clearSecret: false };
  assert.equal(webhookDirty(saved, aligned), false);
  assert.equal(webhookDirty(saved, { ...aligned, url: 'https://hooks.example.org/other' }), true);
  assert.equal(webhookDirty(saved, { ...aligned, active: false }), true);
  assert.equal(webhookDirty(saved, { ...aligned, dueSoon: false }), true);
  assert.equal(webhookDirty(saved, { ...aligned, limitExceeded: true }), true);
  assert.equal(webhookDirty(saved, { ...aligned, secret: 'nouveau' }), true);
  assert.equal(webhookDirty(saved, { ...aligned, clearSecret: true }), true);
});

test('formatWebhookTime formate selon la langue et tolère une date invalide', () => {
  const iso = '2026-12-01T14:30:00.000Z';
  const frFormatted = formatWebhookTime(iso, 'fr');
  const enFormatted = formatWebhookTime(iso, 'en');
  assert.ok(frFormatted.length > 0 && frFormatted !== iso);
  assert.ok(enFormatted.length > 0 && enFormatted !== iso);
  assert.equal(formatWebhookTime('not-a-date', 'fr'), 'not-a-date');
});
