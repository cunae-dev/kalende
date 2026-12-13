// Mode démo (#65) : compte public, données fictives, remise à zéro, actions bloquées, garde-fous.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DEMO_EMAIL, DEMO_EMAIL_EN, DEMO_PASSWORD, DEMO_USERNAME, DEMO_USERNAME_EN, parseDemo, resetDemo } from '../src/demo.ts';
import { prepareDatabase } from '../src/startup.ts';
import { freshDb, PNG_HEADER, setupAdmin, testApp, type Auth } from './helpers.ts';

describe('mode démo : réglage et garde-fous (#65)', () => {
  it('KALENDE_DEMO : off par défaut, on, le reste refusé', () => {
    assert.equal(parseDemo(undefined), false);
    assert.equal(parseDemo('off'), false);
    assert.equal(parseDemo('on'), true);
    assert.throws(() => parseDemo('true'), /KALENDE_DEMO/);
  });

  it('base avec des comptes, non démo : KALENDE_DEMO=on et demo-reset refusés, rien modifié', async () => {
    const app = await testApp();
    try {
      await setupAdmin(app);
      const before = (await app.db.query('SELECT count(*)::int AS n FROM app_user')).rows[0].n;
      await assert.rejects(prepareDatabase(app.db, 'multi', false, true), /KALENDE_DEMO=on refusé/);
      await assert.rejects(resetDemo(app.db, 'multi'), /demo-reset refusé/);
      assert.equal((await app.db.query('SELECT count(*)::int AS n FROM app_user')).rows[0].n, before);
      assert.equal((await app.db.query('SELECT count(*)::int AS n FROM instance WHERE demo')).rows[0].n, 0);
    } finally {
      await app.close();
    }
  });

  it('base de démo démarrée sans KALENDE_DEMO, ou démo avec inscription ouverte : refusé', async () => {
    const db = await freshDb();
    try {
      await prepareDatabase(db, 'standalone', false, true);
      await assert.rejects(prepareDatabase(db, 'standalone', false, false), /Base de démonstration/);
      await assert.rejects(prepareDatabase(db, 'multi', true, true), /KALENDE_SIGNUP=open/);
    } finally {
      await db.end();
    }
  });
});

for (const mode of ['standalone', 'multi'] as const) {
  describe(`mode démo en ${mode} (#65)`, () => {
    let app: Awaited<ReturnType<typeof testApp>>;
    let auth: Auth;
    const identifier = mode === 'multi' ? DEMO_EMAIL : DEMO_USERNAME;
    const login = async () => {
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier, password: DEMO_PASSWORD } });
      assert.equal(response.statusCode, 201, response.body);
      return { authorization: `Bearer ${response.json().token}` };
    };
    before(async () => {
      const db = await freshDb();
      await prepareDatabase(db, mode, false, true);
      assert.equal(await resetDemo(db, mode), 30);
      app = await testApp({ db, mode, demo: true, signupOpen: false, mail: null });
      auth = await login();
    });
    after(() => app.close());

    it('meta donne les identifiants publics ; données d’exemple présentes', async () => {
      const english = mode === 'multi' ? DEMO_EMAIL_EN : DEMO_USERNAME_EN;
      assert.deepEqual((await app.inject({ url: '/api/v1/meta' })).json().demo, {
        identifier,
        password: DEMO_PASSWORD,
        accounts: { fr: { identifier }, en: { identifier: english } },
      });
      assert.equal((await app.inject({ url: '/api/v1/commitments', headers: auth })).json().length, 11);
      assert.equal((await app.inject({ url: '/api/v1/incomes', headers: auth })).json().length, 4);
      const household = (await app.inject({ url: '/api/v1/household', headers: auth })).json();
      assert.deepEqual([household.name, household.monthlyLimitCents], ['Démo Kalende', 450000]);
      const today = new Date().toISOString().slice(0, 7);
      const [month] = (await app.inject({ url: `/api/v1/stats/monthly?from=${today}&to=${today}`, headers: auth })).json();
      assert.ok(month.expenseCents > 0 && month.incomeCents > 0);
    });

    it('actions bloquées : 403 demo_mode ; la saisie reste libre', async () => {
      const blocked = [
        ['GET', '/api/v1/notifications/webhook', undefined],
        ['PUT', '/api/v1/notifications/webhook', {}],
        ['DELETE', '/api/v1/notifications/webhook', undefined],
        ['POST', '/api/v1/notifications/webhook/test', undefined],
        ['PUT', '/api/v1/auth/password', { currentPassword: DEMO_PASSWORD, newPassword: 'un autre mot de passe' }],
        ['POST', '/api/v1/auth/password/forgot', { identifier }],
        ['PATCH', '/api/v1/auth/me', { displayName: 'Pirate' }],
        ['POST', '/api/v1/users', { access: 'temporary_password', username: 'intrus', displayName: 'Intrus', role: 'admin' }],
        ['PATCH', '/api/v1/household', { name: 'Autre nom' }],
      ] as const;
      for (const [method, url, payload] of blocked) {
        const response = await app.inject({ method, url, headers: auth, payload });
        assert.equal(response.statusCode, 403, `${method} ${url}`);
        assert.equal(response.json().code, 'demo_mode', `${method} ${url}`);
      }
      const id = (await app.inject({ url: '/api/v1/commitments', headers: auth })).json()[0].id;
      const upload = await app.inject({ method: 'PUT', url: `/api/v1/commitments/${id}/icon`, headers: { ...auth, 'content-type': 'image/png' }, payload: PNG_HEADER });
      assert.equal(upload.json().code, 'demo_mode');
      assert.equal((await app.inject({ method: 'PATCH', url: '/api/v1/auth/me', headers: auth, payload: { locale: 'en' } })).statusCode, 200);
      assert.equal((await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: auth, payload: { monthlyLimitCents: 100 } })).statusCode, 200);
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/commitments',
        headers: auth,
        payload: { name: 'Ajout d’un visiteur', billing: { amountCents: 500, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } } },
      });
      assert.equal(created.statusCode, 201);
    });

    it('compte anglais (#88) : mêmes données, en anglais, dans un foyer à part', async () => {
      const english = mode === 'multi' ? DEMO_EMAIL_EN : DEMO_USERNAME_EN;
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: english, password: DEMO_PASSWORD } });
      assert.equal(response.statusCode, 201, response.body);
      const en = { authorization: `Bearer ${response.json().token}` };
      assert.equal(response.json().user.locale, 'en');
      const names = (await app.inject({ url: '/api/v1/commitments', headers: en })).json().map((c: { name: string }) => c.name);
      assert.equal(names.length, 11);
      assert.ok(names.includes('Video streaming') && names.includes('Rent') && !names.includes('Loyer'), JSON.stringify(names));
      const incomes = (await app.inject({ url: '/api/v1/incomes', headers: en })).json().map((i: { name: string }) => i.name);
      assert.ok(incomes.includes('Salary') && incomes.includes('Child benefit'), JSON.stringify(incomes));
      const categories = (await app.inject({ url: '/api/v1/references/categories', headers: en })).json().map((c: { name: string }) => c.name);
      assert.ok(categories.includes('Rent') && !categories.includes('Loyer'));
      const rent = (await app.inject({ url: '/api/v1/commitments', headers: en })).json().find((c: { name: string }) => c.name === 'Rent');
      const rentCategory = (await app.inject({ url: '/api/v1/references/categories', headers: en })).json().find((c: { id: string }) => c.id === rent.categoryId);
      assert.equal(rentCategory?.name, 'Rent', 'catégorie anglaise rattachée');
      assert.equal((await app.inject({ url: '/api/v1/household', headers: en })).json().name, 'Kalende demo');
    });

    it('remise à zéro : saisies et sessions effacées, données d’exemple recréées', async () => {
      await resetDemo(app.db, mode);
      assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: auth })).statusCode, 401);
      auth = await login();
      const names = (await app.inject({ url: '/api/v1/commitments', headers: auth })).json().map((c: { name: string }) => c.name);
      assert.equal(names.length, 11);
      assert.ok(!names.includes('Ajout d’un visiteur'));
      assert.equal((await app.inject({ url: '/api/v1/household', headers: auth })).json().monthlyLimitCents, 450000);
      assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: auth })).json().locale, 'fr');
    });
  });
}
