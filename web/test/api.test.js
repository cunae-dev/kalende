import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, apiMessage, createApi, requestApi } from '../src/lib/api.ts';
import { getFieldErrors } from '../src/lib/field-errors.ts';
import { setLocale } from '../src/lib/i18n/index.ts';

test('envoie la requête à l’API de la même origine', async () => {
  const options = { method: 'GET' };
  const response = await requestApi('/health', options, async (url, init) => {
    assert.equal(url, '/api/health');
    assert.equal(init, options);
    return globalThis.Response.json({ status: 'ok' });
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('utilise les routes publiques du contrat 0.4 sans jeton Bearer', async () => {
  /** @type {Array<{ url: string, init: RequestInit }>} */
  const requests = [];
  const client = createApi({
    fetcher: async (url, init) => {
      requests.push({ url, init });
      return globalThis.Response.json({ token: 'exemple' }, { status: 201 });
    },
  });
  await client.meta();
  await client.signup({
    email: 'alex@example.org', householdName: 'Foyer', currency: 'EUR', timezone: 'Europe/Paris',
    displayName: 'Alex', password: 'exemple-non-reel',
  });
  await client.verifyCode('alex@example.org', '482913', 'exemple-non-reel');
  await client.verifyLink('jeton-exemple');
  await client.resendVerification('alex@example.org');
  await client.forgotPassword('alex@example.org');
  await client.resetPassword('jeton-exemple', 'nouveau-exemple-non-reel');
  await client.login({ identifier: 'alex@example.org', password: 'exemple-non-reel' });
  await client.setup({
    code: 'ABCD-EFGH-IJKL-MNOP', username: 'alex', password: 'exemple-non-reel', displayName: 'Alex',
    householdName: 'Foyer', currency: 'EUR', timezone: 'Europe/Paris',
  });

  assert.deepEqual(requests.map(({ url, init }) => [url, init.method]), [
    ['/api/v1/meta', 'GET'], ['/api/v1/auth/signup', 'POST'], ['/api/v1/auth/verify', 'POST'],
    ['/api/v1/auth/verify', 'POST'], ['/api/v1/auth/verify/resend', 'POST'],
    ['/api/v1/auth/password/forgot', 'POST'], ['/api/v1/auth/password/reset', 'POST'],
    ['/api/v1/auth/login', 'POST'], ['/api/v1/setup', 'POST'],
  ]);
  assert.ok(requests.every(({ init }) => !new globalThis.Headers(init.headers).has('Authorization')));
  const bodies = requests.map(({ init }) => init.body ? JSON.parse(String(init.body)) : null);
  assert.equal(bodies[1].timezone, 'Europe/Paris');
  assert.deepEqual(bodies[2], { email: 'alex@example.org', code: '482913', password: 'exemple-non-reel' });
  assert.deepEqual(bodies[3], { token: 'jeton-exemple' });
  assert.deepEqual(bodies[6], { token: 'jeton-exemple', newPassword: 'nouveau-exemple-non-reel' });
  assert.deepEqual(bodies[5], { identifier: 'alex@example.org' });
  assert.deepEqual(bodies[7], { identifier: 'alex@example.org', password: 'exemple-non-reel' });
  assert.equal(bodies[8].code, 'ABCD-EFGH-IJKL-MNOP');
  assert.equal('email' in bodies[8], false);
});

test('joint le jeton Bearer et distingue un refus de connexion d’une session expirée', async () => {
  let expirations = 0;
  const onUnauthorized = () => { expirations += 1; };
  const unauthorized = () => globalThis.Response.json({ code: 'unauthorized' }, { status: 401 });

  const publicApi = createApi({ fetcher: async () => unauthorized(), onUnauthorized });
  await assert.rejects(publicApi.login({ identifier: 'alex', password: 'incorrect' }), { status: 401 });
  assert.equal(expirations, 0);

  const client = createApi({
    token: 'exemple',
    onUnauthorized,
    fetcher: async (url, init) => {
      assert.equal(url, '/api/v1/auth/me');
      assert.equal(new globalThis.Headers(init.headers).get('Authorization'), 'Bearer exemple');
      assert.equal(init.redirect, 'error');
      return unauthorized();
    },
  });
  await assert.rejects(client.me(), { status: 401, code: 'unauthorized' });
  assert.equal(expirations, 1);
});

test('envoie la périodicité imbriquée, une date de fin, puis la limite à retirer', async () => {
  /** @type {Array<[string, string | undefined, unknown]>} */
  const requests = [];
  const client = createApi({
    token: 'exemple',
    fetcher: async (url, init) => {
      requests.push([url, init.method, init.body && JSON.parse(String(init.body))]);
      return url.endsWith('logout')
        ? new globalThis.Response(null, { status: 204 })
        : globalThis.Response.json([]);
    },
  });
  /** @type {import('../src/lib/api.ts').CommitmentInput} */
  const subscription = {
    name: 'Internet',
    endDate: null,
    billing: {
      amountCents: 1999,
      schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2026-11-01' },
    },
  };
  await client.addCommitment(subscription);
  await client.updateCommitment('exemple', { name: 'Internet', endDate: '2026-11-28' });
  await client.setLimit(0);
  await client.setLimit(null);
  await client.month('2026-11');
  assert.equal(await client.logout(), undefined);

  assert.deepEqual(requests, [
    ['/api/v1/commitments', 'POST', subscription],
    ['/api/v1/commitments/exemple', 'PATCH', { name: 'Internet', endDate: '2026-11-28' }],
    ['/api/v1/household', 'PATCH', { monthlyLimitCents: 0 }],
    ['/api/v1/household', 'PATCH', { monthlyLimitCents: null }],
    ['/api/v1/stats/monthly?from=2026-11&to=2026-11', 'GET', undefined],
    ['/api/v1/auth/logout', 'POST', undefined],
  ]);
});

test('programme un prix à partir d’une date sans remplacer la périodicité', async () => {
  const change = { effectiveFrom: '2026-12-01', amountCents: 2499 };
  const client = createApi({
    token: 'exemple',
    fetcher: async (url, init) => {
      assert.equal(url, '/api/v1/entries/exemple/revisions');
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(String(init.body)), change);
      return globalThis.Response.json({ ...change, id: 'exemple', schedule: null }, { status: 201 });
    },
  });
  assert.equal((await client.addRevision('exemple', change)).schedule, null);
});

test('un refus 422 conserve les erreurs de chaque champ sans fermer la session', async () => {
  const errors = [{ field: 'currentPassword', message: 'mot de passe actuel incorrect' },
    { field: '/billing/schedule/anchorDate', message: 'date refusée' }];
  const client = createApi({
    token: 'exemple',
    onUnauthorized: () => assert.fail('La session doit rester ouverte'),
    fetcher: async () => globalThis.Response.json({ code: 'invalid_current_password', errors }, { status: 422 }),
  });
  await assert.rejects(client.changePassword('incorrect', 'mot-de-passe-fictif'), (cause) => {
    assert.ok(cause instanceof ApiError);
    assert.deepEqual(cause.errors, errors);
    assert.deepEqual([...getFieldErrors(cause)], [
      ['currentPassword', ['mot de passe actuel incorrect']], ['billing.schedule.anchorDate', ['date refusée']],
    ]);
    return true;
  });
});

test('demande les échéances, dépenses et revenus, sans ignorer les bornes inclusives', async () => {
  const client = createApi({
    token: 'exemple',
    fetcher: async (url) => {
      assert.equal(url, '/api/v1/occurrences?from=2028-02-01&to=2028-02-29');
      return globalThis.Response.json([]);
    },
  });
  assert.deepEqual(await client.occurrences('2028-02-01', '2028-02-29'), []);
});

test('routes de compte et de membres du contrat 0.4, avec le jeton Bearer', async () => {
  /** @type {Array<{ url: string, method?: string, body: unknown, auth: string | null }>} */
  const requests = [];
  const client = createApi({
    token: 'exemple',
    fetcher: async (url, init) => {
      requests.push({
        url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null,
        auth: new globalThis.Headers(init.headers).get('Authorization'),
      });
      return globalThis.Response.json({ status: 'accepted' }, { status: 202 });
    },
  });
  await client.updateMe({ username: 'alex2', currentPassword: 'exemple-non-reel' });
  await client.sendEmailConfirmation();
  await client.addMember({ access: 'temporary_password', username: 'sam', displayName: 'Sam', role: 'user' });
  await client.addMember({ access: 'invitation', email: 'sam@example.org', displayName: 'Sam', role: 'user' });
  await client.temporaryPassword('id/1');
  assert.deepEqual(requests.map(({ url, method }) => [url, method]), [
    ['/api/v1/auth/me', 'PATCH'], ['/api/v1/auth/email/verification', 'POST'], ['/api/v1/users', 'POST'],
    ['/api/v1/users', 'POST'], ['/api/v1/users/id%2F1/temporary-password', 'POST'],
  ]);
  assert.ok(requests.every(({ auth }) => auth === 'Bearer exemple'));
  assert.deepEqual(requests[2]?.body, { access: 'temporary_password', username: 'sam', displayName: 'Sam', role: 'user' });
  assert.equal(requests[1]?.body, null);
});

test('messages des refus propres aux comptes 0.4', () => {
  /** @param {number} status @param {string} code */
  const message = (status, code) => apiMessage(new ApiError(status, code), 'repli');
  assert.equal(message(409, 'username_taken'), 'Ce pseudo est déjà pris.');
  assert.equal(message(403, 'invalid_setup_code'), 'Ce code d’installation n’est pas le bon. Recopiez celui du journal du serveur.');
  assert.equal(message(409, 'mail_disabled'), 'L’envoi de mails n’est pas réglé sur ce serveur.');
  assert.equal(message(403, 'password_change_required'), 'Choisissez d’abord un nouveau mot de passe.');
});

test('meta : un serveur 0.4 (service, selfhost) est lu sous les noms de la 0.5 (#85)', async () => {
  /** @param {string | undefined} mode */
  const meta = (mode) => createApi({ fetcher: async () => globalThis.Response.json({ name: 'kalende', version: '0.4.1', mode }) }).meta();
  assert.equal((await meta('service')).mode, 'multi');
  assert.equal((await meta('selfhost')).mode, 'standalone');
  assert.equal((await meta('multi')).mode, 'multi');
  assert.equal((await meta('standalone')).mode, 'standalone');
  assert.equal((await meta(undefined)).mode, undefined);
});

test('aperçu d’une icône (#93) : adresse de la même origine, nom encodé', () => {
  const client = createApi();
  assert.equal(client.iconPreview('netflix'), '/api/v1/icon-library/netflix/preview');
  assert.equal(client.iconPreview('apple-tv-plus'), '/api/v1/icon-library/apple-tv-plus/preview');
  assert.equal(client.iconPreview('a b/c?d'), '/api/v1/icon-library/a%20b%2Fc%3Fd/preview');
});

test('routes webhook (#133) : lecture, enregistrement, test et retrait', async () => {
  /** @type {Array<{ url: string, init: RequestInit }>} */
  const requests = [];
  const config = {
    url: 'https://hooks.example.org/kalende',
    active: true,
    events: { dueSoon: true, limitExceeded: false },
    hasSecret: true,
    lastStatus: null,
  };
  const responses = [
    globalThis.Response.json(null),
    globalThis.Response.json(config),
    globalThis.Response.json({ ok: true, status: 200, durationMs: 42 }),
    new globalThis.Response(null, { status: 204 }),
  ];
  const client = createApi({
    token: 'session-exemple',
    fetcher: async (url, init) => {
      requests.push({ url, init });
      return /** @type {Response} */ (responses.shift());
    },
  });

  assert.equal(await client.webhook(), null);
  assert.deepEqual(
    await client.saveWebhook({
      url: 'https://hooks.example.org/kalende',
      active: true,
      events: { dueSoon: true, limitExceeded: false },
      secret: 'mon-secret',
    }),
    config,
  );
  assert.deepEqual(await client.testWebhook(), { ok: true, status: 200, durationMs: 42 });
  assert.equal(await client.deleteWebhook(), undefined);

  assert.deepEqual(requests.map(({ url, init }) => [url, init.method]), [
    ['/api/v1/notifications/webhook', 'GET'],
    ['/api/v1/notifications/webhook', 'PUT'],
    ['/api/v1/notifications/webhook/test', 'POST'],
    ['/api/v1/notifications/webhook', 'DELETE'],
  ]);
  assert.deepEqual(JSON.parse(String(requests[1]?.init.body)), {
    url: 'https://hooks.example.org/kalende',
    active: true,
    events: { dueSoon: true, limitExceeded: false },
    secret: 'mon-secret',
  });
  assert.equal(requests[2]?.init.body, undefined);
});

test('erreurs webhook (#133) traduites en français et en anglais', () => {
  const err422 = new ApiError(422, 'validation_failed', [
    { field: 'url', code: 'webhook_url', message: 'URL HTTPS ou destination non autorisée' },
    { field: 'secret', code: 'webhook_key_required', message: 'KALENDE_SECRET non configurée' },
  ]);

  setLocale('fr', null);
  try {
    const frFields = getFieldErrors(err422);
    assert.deepEqual(frFields.get('url'), ['Adresse HTTPS non valide ou destination refusée par le serveur.']);
    assert.deepEqual(frFields.get('secret'), ['Le serveur doit définir KALENDE_SECRET (au moins 32 caractères) pour chiffrer un secret.']);
    assert.equal(apiMessage(new ApiError(403, 'token_forbidden'), 'repli'), 'Cette action demande une connexion normale, pas un jeton d’API.');
    assert.equal(apiMessage(new ApiError(403, 'demo_mode'), 'repli'), 'Ce n’est pas possible dans la démo : le compte est partagé par tous les visiteurs.');

    setLocale('en', null);
    const enFields = getFieldErrors(err422);
    assert.deepEqual(enFields.get('url'), ['Invalid HTTPS address, or destination refused by the server.']);
    assert.deepEqual(enFields.get('secret'), ['The server must set KALENDE_SECRET (at least 32 characters) to encrypt a secret.']);
    assert.equal(apiMessage(new ApiError(403, 'token_forbidden'), 'fallback'), 'This action requires a normal sign-in, not an API token.');
    assert.equal(apiMessage(new ApiError(403, 'demo_mode'), 'fallback'), 'That isn’t possible in the demo: the account is shared by every visitor.');
  } finally {
    setLocale('fr', null);
  }
});

test('rejoindre un espace (#139) : aperçu puis confirmation, avec le jeton Bearer', async () => {
  /** @type {Array<{ url: string, method?: string, body: unknown, auth: string | null }>} */
  const requests = [];
  const client = createApi({
    token: 'exemple',
    fetcher: async (url, init) => {
      requests.push({
        url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null,
        auth: new globalThis.Headers(init.headers).get('Authorization'),
      });
      return globalThis.Response.json({ householdName: 'Foyer B' });
    },
  });
  assert.deepEqual(await client.joinPreview('jeton-exemple'), { householdName: 'Foyer B' });
  await client.join('jeton-exemple');
  await client.join('jeton-exemple', true);
  assert.deepEqual(requests.map(({ url, method, body }) => [url, method, body]), [
    ['/api/v1/auth/join/preview', 'POST', { token: 'jeton-exemple' }],
    // Suppression de l'espace quitté : seulement sur confirmation explicite.
    ['/api/v1/auth/join', 'POST', { token: 'jeton-exemple' }],
    ['/api/v1/auth/join', 'POST', { token: 'jeton-exemple', deleteHousehold: true }],
  ]);
  assert.ok(requests.every(({ auth }) => auth === 'Bearer exemple'));
});

test('refus propres à l’invitation d’un compte existant (#139), en français et en anglais', () => {
  /** @param {string} code */
  const message = (code) => apiMessage(new ApiError(409, code), 'repli');
  setLocale('fr', null);
  try {
    assert.equal(message('wrong_account'), 'Cette invitation a été envoyée à une autre adresse que celle de ce compte. Connectez-vous avec le compte de l’adresse invitée.');
    assert.equal(message('already_member'), 'Vous faites déjà partie de cet espace.');
    setLocale('en', null);
    assert.equal(message('wrong_account'), 'This invitation was sent to a different address from this account’s. Sign in with the account of the invited address.');
    assert.equal(message('already_member'), 'You are already a member of this space.');
  } finally {
    setLocale('fr', null);
  }
});
