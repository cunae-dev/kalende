// #67 : jetons personnels (montrés une fois, empreinte, lecture seule ou écriture, expiration, révocation).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { MAX_TOKENS_PER_ACCOUNT } from '../src/routes/tokens.ts';
import { createUser, PASSWORD, setupAdmin, signupBody, testApp, type Auth } from './helpers.ts';

const schedule = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' };

describe('jetons personnels (#67)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    await app.inject({ method: 'POST', url: '/api/v1/commitments', headers: admin, payload: { name: 'Vidéo', billing: { amountCents: 999, schedule } } });
  });
  after(() => app.close());

  const create = (payload: object, headers: Auth = admin) => app.inject({ method: 'POST', url: '/api/v1/auth/tokens', headers, payload });
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  it('montré une seule fois, gardé en empreinte, jamais relisté', async () => {
    const created = await create({ name: 'Script de suivi', scope: 'read' });
    assert.equal(created.statusCode, 201);
    const { token, id, scope, expiresAt } = created.json();
    assert.match(token, /^kal_[A-Za-z0-9_-]{43}$/);
    assert.deepEqual([scope, expiresAt], ['read', null]);
    const list = (await app.inject({ url: '/api/v1/auth/tokens', headers: admin })).json();
    assert.deepEqual(list.map((t: { id: string }) => t.id), [id]);
    assert.ok(!JSON.stringify(list).includes(token));
    const stored = (await app.db.query('SELECT token_hash FROM api_token')).rows[0].token_hash;
    assert.match(stored, /^[0-9a-f]{64}$/);
    assert.ok(!stored.includes(token));
  });

  it('lecture seule : lit les données du foyer, toute écriture refusée (403 token_read_only)', async () => {
    const { token } = (await create({ name: 'Lecture', scope: 'read' })).json();
    const list = await app.inject({ url: '/api/v1/commitments', headers: bearer(token) });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(list.json().map((c: { name: string }) => c.name), ['Vidéo']);
    const write = await app.inject({ method: 'POST', url: '/api/v1/commitments', headers: bearer(token), payload: { name: 'X', billing: { amountCents: 1, schedule } } });
    assert.deepEqual([write.statusCode, write.json().code], [403, 'token_read_only']);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: bearer(token) })).statusCode, 200);
  });

  it('lecture-écriture : écrit les données, mais jamais le compte, les jetons ni les membres', async () => {
    const { token } = (await create({ name: 'Import', scope: 'write' })).json();
    const write = await app.inject({ method: 'POST', url: '/api/v1/commitments', headers: bearer(token), payload: { name: 'Par script', billing: { amountCents: 1, schedule } } });
    assert.equal(write.statusCode, 201);
    for (const [method, url, payload] of [
      ['PATCH', '/api/v1/auth/me', { displayName: 'Pirate' }],
      ['PUT', '/api/v1/auth/password', { currentPassword: PASSWORD, newPassword: 'un autre mot de passe' }],
      ['POST', '/api/v1/auth/tokens', { name: 'Escalade', scope: 'write' }],
      ['GET', '/api/v1/auth/tokens', undefined],
      ['POST', '/api/v1/auth/logout', undefined],
      ['POST', '/api/v1/users', { access: 'temporary_password', username: 'intrus', displayName: 'I', role: 'admin' }],
    ] as const) {
      const response = await app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
      assert.deepEqual([response.statusCode, response.json().code], [403, 'token_forbidden'], `${method} ${url}`);
    }
    assert.equal((await app.inject({ url: '/api/v1/users', headers: bearer(token) })).statusCode, 200);
  });

  it('révocation : le jeton cesse aussitôt ; un jeton d’un autre compte ne se révoque pas (404)', async () => {
    const { token, id } = (await create({ name: 'À révoquer', scope: 'read' })).json();
    const other = await setupAdmin(app, 'autre@exemple.test', 'Autre');
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/auth/tokens/${id}`, headers: other })).statusCode, 404);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(token) })).statusCode, 200);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/auth/tokens/${id}`, headers: admin })).statusCode, 204);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(token) })).statusCode, 401);
    // L'autre foyer ne voit pas les données du premier avec son propre jeton.
    const mine = (await create({ name: 'Autre', scope: 'read' }, other)).json().token;
    assert.deepEqual((await app.inject({ url: '/api/v1/commitments', headers: bearer(mine) })).json(), []);
  });

  it('expiration : date passée refusée à la création ; jeton expiré : 401', async () => {
    const past = await create({ name: 'Passé', scope: 'read', expiresAt: '2020-01-01T00:00:00Z' });
    assert.deepEqual([past.statusCode, past.json().errors[0].code], [422, 'in_the_past']);
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const { token, id, expiresAt } = (await create({ name: 'Demain', scope: 'read', expiresAt: future })).json();
    assert.equal(expiresAt, future);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(token) })).statusCode, 200);
    await app.db.query("UPDATE api_token SET expires_at = now() - interval '1 second' WHERE id = $1", [id]);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(token) })).statusCode, 401);
  });

  it(`au plus ${MAX_TOKENS_PER_ACCOUNT} jetons par compte (409 limit_reached)`, async () => {
    const count = (await app.db.query('SELECT count(*)::int AS n FROM api_token WHERE user_id = (SELECT id FROM app_user WHERE email = $1)', [signupBody.email])).rows[0].n;
    for (let i = count; i < MAX_TOKENS_PER_ACCOUNT; i += 1) await create({ name: `J${i}`, scope: 'read' });
    const extra = await create({ name: 'Un de trop', scope: 'read' });
    assert.deepEqual([extra.statusCode, extra.json().code, extra.json().errors[0].field], [409, 'limit_reached', 'tokens']);
  });

  it('changement de mot de passe ou compte désactivé : tous les jetons du compte tombent', async () => {
    const user = await setupAdmin(app, 'jetons@exemple.test', 'Jetons');
    const { token } = (await create({ name: 'Avant', scope: 'read' }, user)).json();
    await app.inject({ method: 'PUT', url: '/api/v1/auth/password', headers: user, payload: { currentPassword: PASSWORD, newPassword: 'nouveau mot de passe solide' } });
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(token) })).statusCode, 401);
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: 'jetons@exemple.test', password: 'nouveau mot de passe solide' } });
    const fresh = { authorization: `Bearer ${login.json().token}` };
    const second = (await create({ name: 'Après', scope: 'read' }, fresh)).json().token;
    await app.db.query("UPDATE app_user SET disabled_at = now() WHERE email = 'jetons@exemple.test'");
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(second) })).statusCode, 401);
  });

  it('désactivation par l’admin dans l’app et mot de passe oublié : les jetons du compte tombent', async () => {
    const member = await createUser(app, 'membre-jetons', admin);
    const memberId = (await app.db.query("SELECT id FROM app_user WHERE email = 'membre-jetons@exemple.test'")).rows[0].id;
    const { token } = (await create({ name: 'Membre', scope: 'read' }, member)).json();
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(token) })).statusCode, 200);
    const disabled = await app.inject({ method: 'PATCH', url: `/api/v1/users/${memberId}`, headers: admin, payload: { disabled: true } });
    assert.equal(disabled.statusCode, 200);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(token) })).statusCode, 401);
    assert.equal((await app.db.query('SELECT 1 FROM api_token WHERE user_id = $1', [memberId])).rowCount, 0);

    const owner = await setupAdmin(app, 'oubli-jetons@exemple.test', 'Oubli');
    const forgotten = (await create({ name: 'Oubli', scope: 'read' }, owner)).json().token;
    await app.mail?.idle();
    app.mailer.sent.length = 0;
    await app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { identifier: 'oubli-jetons@exemple.test' } });
    await app.mail?.idle();
    const link = decodeURIComponent(/reinitialiser\?token=([^,\s]+)/.exec(app.mailer.sent[0]?.text ?? '')?.[1] as string);
    const reset = await app.inject({ method: 'POST', url: '/api/v1/auth/password/reset', payload: { token: link, newPassword: 'un tout nouveau mot de passe' } });
    assert.equal(reset.statusCode, 204);
    assert.equal((await app.inject({ url: '/api/v1/commitments', headers: bearer(forgotten) })).statusCode, 401);
  });
});
