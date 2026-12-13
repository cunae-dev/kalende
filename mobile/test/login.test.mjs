import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi, identifierKind, t } from '../src/shared.ts';

test('le champ de connexion suit le mode du serveur et son réglage mail', () => {
  assert.equal(identifierKind('multi', true).type, 'email');
  assert.equal(identifierKind('standalone', true).label, t('login.usernameOrEmail'));
  assert.equal(identifierKind('standalone', false).label, t('acc.username'));
});

test('le client mobile demande un lien par le même endpoint que le web', async () => {
  const api = createApi({ fetcher: async (url, options) => {
    assert.equal(url, '/api/v1/auth/password/forgot');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { identifier: 'exemple' });
    return globalThis.Response.json({ status: 'accepted' }, { status: 202 });
  } });
  assert.deepEqual(await api.forgotPassword('exemple'), { status: 'accepted' });
});
