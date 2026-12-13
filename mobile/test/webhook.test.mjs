import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildWebhookInput, createApi, formatWebhookTime, generateWebhookSecret, validateWebhookUrl, webhookDirty,
} from '../src/shared.ts';

test('shared réexporte les utilitaires webhook de web/src/lib/webhook.ts', () => {
  assert.equal(validateWebhookUrl('https://hooks.example.org/kalende'), null);
  assert.equal(validateWebhookUrl('http://hooks.example.org/kalende'), 'https');
  assert.equal(validateWebhookUrl(''), 'required');
  assert.equal(validateWebhookUrl('https://user:pass@hooks.example.org/hook'), 'credentials');
  assert.equal(validateWebhookUrl('https://hooks.example.org/hook#part'), 'fragment');
  assert.equal(validateWebhookUrl('https://hooks.example.org:8443/hook'), 'port');

  assert.deepEqual(
    buildWebhookInput({
      url: '  https://hooks.example.org/kalende  ',
      active: true,
      dueSoon: true,
      limitExceeded: false,
      secret: '  secret-123  ',
      clearSecret: false,
    }),
    {
      url: 'https://hooks.example.org/kalende',
      active: true,
      events: { dueSoon: true, limitExceeded: false },
      secret: 'secret-123',
    },
  );

  assert.deepEqual(
    buildWebhookInput({
      url: 'https://hooks.example.org/kalende',
      active: false,
      dueSoon: false,
      limitExceeded: true,
      secret: 'ignored',
      clearSecret: true,
    }),
    {
      url: 'https://hooks.example.org/kalende',
      active: false,
      events: { dueSoon: false, limitExceeded: true },
      secret: null,
    },
  );

  assert.equal(
    webhookDirty(
      {
        url: 'https://hooks.example.org/kalende',
        active: true,
        events: { dueSoon: true, limitExceeded: false },
        hasSecret: false,
        lastStatus: null,
      },
      {
        url: 'https://hooks.example.org/kalende',
        active: true,
        dueSoon: true,
        limitExceeded: false,
        secret: '',
        clearSecret: false,
      },
    ),
    false,
  );

  assert.equal(
    webhookDirty(
      null,
      { url: '', active: true, dueSoon: true, limitExceeded: true, secret: '', clearSecret: false },
    ),
    false,
  );
  assert.equal(
    webhookDirty(
      null,
      { url: 'https://hooks.example.org', active: true, dueSoon: true, limitExceeded: true, secret: '', clearSecret: false },
    ),
    true,
  );

  const hex = generateWebhookSecret(16, {
    getRandomValues(array) {
      array.fill(0xab);
      return array;
    },
  });
  assert.equal(hex, 'ab'.repeat(16));

  assert.equal(formatWebhookTime('invalid', 'fr'), 'invalid');
  assert.ok(formatWebhookTime('2026-12-01T10:15:00.000Z', 'en').length > 0);
});

test('createApi expose webhook, saveWebhook, deleteWebhook et testWebhook', async () => {
  const calls = [];
  const sampleConfig = {
    url: 'https://hooks.example.org/kalende',
    active: true,
    events: { dueSoon: true, limitExceeded: true },
    hasSecret: true,
    lastStatus: null,
  };
  const fetcher = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ?? null });
    if (url.endsWith('/notifications/webhook/test')) {
      return new globalThis.Response(JSON.stringify({ ok: true, status: 204, durationMs: 42 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if ((init.method ?? 'GET') === 'DELETE') {
      return new globalThis.Response(null, { status: 204 });
    }
    return new globalThis.Response(JSON.stringify(sampleConfig), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const client = createApi({ token: 'tok', fetcher });
  assert.deepEqual(await client.webhook(), sampleConfig);
  await client.saveWebhook({
    url: sampleConfig.url,
    active: false,
    events: { dueSoon: true, limitExceeded: false },
    secret: null,
  });
  assert.deepEqual(await client.testWebhook(), { ok: true, status: 204, durationMs: 42 });
  await client.deleteWebhook();

  assert.deepEqual(
    calls.map((c) => [c.method, c.url]),
    [
      ['GET', '/api/v1/notifications/webhook'],
      ['PUT', '/api/v1/notifications/webhook'],
      ['POST', '/api/v1/notifications/webhook/test'],
      ['DELETE', '/api/v1/notifications/webhook'],
    ],
  );
  assert.deepEqual(JSON.parse(calls[1].body), {
    url: sampleConfig.url,
    active: false,
    events: { dueSoon: true, limitExceeded: false },
    secret: null,
  });
});
