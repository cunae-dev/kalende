// #75 : limite d'essais par compte, empreintes renforcées, mot de passe à la validation de
// l'inscription, plafonds par foyer et débit des routes connectées.
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { LIMITS } from '../src/limits.ts';
import { MAX_LOGIN_FAILURES } from '../src/login-limit.ts';
import { PASSWORD, setupAdmin, signupBody, testApp, type Auth } from './helpers.ts';

const relaxed = { loginRateLimit: { max: 1000, timeWindow: '1 minute' }, apiRateLimit: { max: 10_000, timeWindow: '1 minute' } };
const login = (app: Awaited<ReturnType<typeof testApp>>, identifier: string, password: string) =>
  app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier, password } });

describe('limite d’essais par compte (#75)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  before(async () => {
    app = await testApp(relaxed);
    await setupAdmin(app);
  });
  after(() => app.close());

  it(`${MAX_LOGIN_FAILURES} échecs : le compte est bloqué, même avec le bon mot de passe et une autre casse`, async () => {
    for (let i = 0; i < MAX_LOGIN_FAILURES; i += 1) {
      assert.equal((await login(app, signupBody.email, 'mauvais mot de passe')).statusCode, 401);
    }
    const locked = await login(app, signupBody.email.toUpperCase(), PASSWORD);
    assert.equal(locked.statusCode, 429);
    assert.equal(locked.json().code, 'too_many_attempts');
    assert.ok(Number(locked.headers['retry-after']) > 0);
    // Fenêtre écoulée : le compte se débloque.
    await app.db.query("UPDATE login_failure SET first_at = now() - interval '16 minutes'");
    assert.equal((await login(app, signupBody.email, PASSWORD)).statusCode, 201);
    assert.equal((await app.db.query('SELECT count(*)::int AS n FROM login_failure')).rows[0].n, 0, 'succès : compteur effacé');
  });

  it('identifiant sans compte : même comportement, seule une empreinte est gardée', async () => {
    for (let i = 0; i < MAX_LOGIN_FAILURES; i += 1) await login(app, 'personne@exemple.test', 'x');
    assert.equal((await login(app, 'personne@exemple.test', 'x')).statusCode, 429);
    const keys = (await app.db.query('SELECT key FROM login_failure')).rows.map((r) => r.key as string);
    assert.ok(keys.every((key) => !key.includes('personne')), JSON.stringify(keys));
  });
});

describe('empreintes scrypt renforcées (#75)', () => {
  it('une empreinte p = 1 reste valable et devient p = 3 à la connexion', async () => {
    const app = await testApp(relaxed);
    try {
      await setupAdmin(app);
      const salt = randomBytes(16);
      const key = scryptSync(PASSWORD.normalize('NFC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
      const old = ['scrypt', 2 ** 15, 8, 1, salt.toString('base64url'), key.toString('base64url')].join('$');
      await app.db.query('UPDATE app_user SET password_hash = $1', [old]);
      assert.equal((await login(app, signupBody.email, PASSWORD)).statusCode, 201);
      const { rows } = await app.db.query('SELECT password_hash FROM app_user');
      assert.match(rows[0].password_hash, /^scrypt\$32768\$8\$3\$/);
      assert.equal((await login(app, signupBody.email, PASSWORD)).statusCode, 201);
    } finally {
      await app.close();
    }
  });
});

describe('mot de passe redemandé à la validation de l’inscription (#75)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  before(async () => {
    app = await testApp(relaxed);
  });
  after(() => app.close());

  const signup = (password: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'cible@exemple.test', password } });
  const verify = (payload: object) => app.inject({ method: 'POST', url: '/api/v1/auth/verify', payload });
  const lastMail = async () => {
    await app.mail?.idle();
    const text = app.mailer.sent.at(-1)?.text ?? '';
    return { token: decodeURIComponent(/valider\?token=([^,\s]+)/.exec(text)?.[1] ?? ''), code: /code (\d{6})/.exec(text)?.[1] ?? '' };
  };

  it('inscription remplacée par un tiers : le lien reçu ne valide pas le compte avec son mot de passe', async () => {
    await signup('mot de passe de la personne');
    await signup('mot de passe du tiers');
    const { token } = await lastMail();
    const missing = await verify({ token });
    assert.equal(missing.statusCode, 422, missing.body);
    assert.deepEqual([missing.json().code, missing.json().errors[0].code], ['password_required', 'password_required']);
    const wrong = await verify({ token, password: 'mot de passe de la personne' });
    assert.deepEqual([wrong.statusCode, wrong.json().code], [422, 'invalid_password']);
    const pending = await app.db.query("SELECT signup_pending FROM app_user WHERE email = 'cible@exemple.test'");
    assert.deepEqual(pending.rows, [{ signup_pending: true }], 'compte toujours en attente');
    // La personne se réinscrit : son mot de passe remplace celui du tiers, et son lien marche.
    await signup('mot de passe de la personne');
    const fresh = await lastMail();
    assert.equal((await verify({ token: fresh.token, password: 'mot de passe de la personne' })).statusCode, 201);
  });

  it('code : sans mot de passe ou avec un faux, le code reste valable ; avec le bon, 201', async () => {
    await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'code@exemple.test' } });
    const { code } = await lastMail();
    assert.equal((await verify({ email: 'code@exemple.test', code })).json().code, 'password_required');
    assert.equal((await verify({ email: 'code@exemple.test', code, password: 'pas le bon' })).json().code, 'invalid_password');
    const ok = await verify({ email: 'code@exemple.test', code, password: PASSWORD });
    assert.equal(ok.statusCode, 201);
    assert.ok(ok.json().token);
  });
});

describe('plafonds par foyer et débit (#75)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let householdId: string;
  const schedule = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' };
  before(async () => {
    app = await testApp(relaxed);
    admin = await setupAdmin(app);
    householdId = (await app.db.query('SELECT household_id FROM app_user LIMIT 1')).rows[0].household_id;
  });
  after(() => app.close());

  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: admin, payload });
  const limited = (response: { statusCode: number; json: () => { code: string; errors: { field: string; params: { limit: number } }[] } }, field: string, limit: number) => {
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().code, 'limit_reached');
    assert.deepEqual([response.json().errors[0]?.field, response.json().errors[0]?.params.limit], [field, limit]);
  };

  it('listes : 200 par liste', async () => {
    await app.db.query(
      `INSERT INTO category (household_id, name) SELECT $1, 'c' || g FROM generate_series(1, $2) g`,
      [householdId, LIMITS.references - 13],
    );
    limited(await post('/api/v1/references/categories', { name: 'Une de trop' }), 'categories', LIMITS.references);
    assert.equal((await post('/api/v1/references/payment-methods', { name: 'Autre liste' })).statusCode, 201);
  });

  it('abonnements et revenus : 1 000 ensemble ; révisions : 500 par entrée', async () => {
    const first = (await post('/api/v1/commitments', { name: 'Premier', billing: { amountCents: 1, schedule } })).json().id;
    await app.db.query(
      `WITH e AS (INSERT INTO recurring_entry (household_id, direction, name, currency)
                  SELECT $1, 'expense', 'e' || g, 'EUR' FROM generate_series(1, $2) g RETURNING id)
       INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date)
       SELECT id, '2027-01-01', 1, 'month', 1, '2027-01-01' FROM e`,
      [householdId, LIMITS.entries - 1],
    );
    limited(await post('/api/v1/commitments', { name: 'Trop', billing: { amountCents: 1, schedule } }), 'entries', LIMITS.entries);
    await app.db.query(
      `INSERT INTO revision (entry_id, effective_from, amount_cents)
       SELECT $1, date '2027-01-01' + g, 2 FROM generate_series(1, $2) g`,
      [first, LIMITS.revisions - 1],
    );
    limited(await post(`/api/v1/entries/${first}/revisions`, { effectiveFrom: '2030-01-01', amountCents: 3 }), 'revisions', LIMITS.revisions);
  });

  it('icônes : 50 Mo par foyer ; l’icône remplacée ne compte pas', async () => {
    const [a, b] = (await app.inject({ url: '/api/v1/commitments', headers: admin })).json().slice(0, 2).map((c: { id: string }) => c.id);
    await app.db.query(
      `INSERT INTO commitment_icon (entry_id, household_id, content_type, data, byte_size, sha256)
       VALUES ($1, $2, 'image/png', convert_to(repeat('a', $3), 'UTF8'), $3, 'x')`,
      [a, householdId, LIMITS.iconBytes - 10],
    );
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
    const put = (id: string) => app.inject({ method: 'PUT', url: `/api/v1/commitments/${id}/icon`, headers: { ...admin, 'content-type': 'image/png' }, payload: png });
    limited(await put(b), 'icon', LIMITS.iconBytes);
    assert.equal((await put(a)).statusCode, 200, 'remplacer la grosse icône reste possible');
  });

  it('membres : 50 par foyer', async () => {
    await app.db.query(
      `INSERT INTO app_user (household_id, username, display_name, role) SELECT $1, 'm' || g, 'M', 'user' FROM generate_series(1, $2) g`,
      [householdId, LIMITS.members - 1],
    );
    limited(await post('/api/v1/users', { access: 'invitation', email: 'trop@exemple.test', displayName: 'Trop', role: 'user' }), 'members', LIMITS.members);
  });

  it('débit : les jetons inconnus sont limités sans consommer le quota du compte', async () => {
    const small = await testApp({ ...relaxed, apiRateLimit: { max: 3, timeWindow: '1 minute' } });
    try {
      const account = await setupAdmin(small, 'quota@exemple.test');
      assert.equal((await small.inject({ url: '/api/v1/household', headers: account })).statusCode, 200);
      const invalid = { authorization: 'Bearer fixture-jeton-non-reconnu' };
      const statuses = [];
      for (let i = 0; i < 4; i += 1) {
        const response = await small.inject({ url: '/api/v1/household', headers: invalid });
        statuses.push(response.statusCode);
        if (response.statusCode === 429) assert.ok(response.headers['retry-after']);
      }
      assert.deepEqual(statuses, [401, 401, 401, 429]);
    } finally {
      await small.close();
    }
  });

  it('débit : compté par compte, sans gêner les autres comptes', async () => {
    const small = await testApp({ ...relaxed, apiRateLimit: { max: 3, timeWindow: '1 minute' } });
    try {
      const a = await setupAdmin(small, 'a@exemple.test', 'A');
      const b = await setupAdmin(small, 'b@exemple.test', 'B');
      const statuses = [];
      for (let i = 0; i < 4; i += 1) statuses.push((await small.inject({ url: '/api/v1/household', headers: a })).statusCode);
      assert.deepEqual(statuses, [200, 200, 200, 429]);
      assert.equal((await small.inject({ url: '/api/v1/household', headers: b })).statusCode, 200);
    } finally {
      await small.close();
    }
  });
});
