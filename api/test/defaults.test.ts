import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { CODE_MIGRATIONS, DEFAULT_CATEGORIES, DEFAULT_INCOME_TYPES, DEFAULT_PAYMENT_METHODS, seedReferences } from '../src/defaults.ts';
import { migrate } from '../src/migrate.ts';
import { setupAdmin, signupBody, testApp, type Auth } from './helpers.ts';

const sorted = (names: readonly string[]) => [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

describe('listes préremplies d’un foyer (#50)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
  });
  after(() => app.close());

  const names = async (kind: string, headers: Auth = admin) =>
    (await app.inject({ url: `/api/v1/references/${kind}`, headers })).json().map((r: { name: string }) => r.name);

  it('foyer neuf : catégories et types de revenu préremplis, aucun moyen de paiement', async () => {
    assert.deepEqual(sorted(await names('categories')), sorted(DEFAULT_CATEGORIES));
    assert.deepEqual(await names('payment-methods'), []);
    assert.deepEqual(sorted(await names('income-types')), sorted(DEFAULT_INCOME_TYPES));
  });

  it('un moyen de paiement s’ajoute, se renomme et se supprime', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/references/payment-methods',
      headers: admin,
      payload: { name: 'BNP Visa perso' },
    });
    assert.equal(created.statusCode, 201, created.body);
    const { id } = created.json();
    assert.equal(
      (await app.inject({ method: 'PATCH', url: `/api/v1/references/payment-methods/${id}`, headers: admin, payload: { name: 'BNP Perso' } })).statusCode,
      200,
    );
    assert.deepEqual(await names('payment-methods'), ['BNP Perso']);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/references/payment-methods/${id}`, headers: admin })).statusCode, 204);
    assert.deepEqual(await names('payment-methods'), []);
  });

  it('inscription en attente remplacée : pas de doublon', async () => {
    await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'attente@exemple.test' } });
    await app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'attente@exemple.test', householdName: 'Autre nom' } });
    const { rows } = await app.db.query(
      `SELECT count(*)::int AS n FROM category c JOIN app_user u ON u.household_id = c.household_id
       WHERE u.email = 'attente@exemple.test'`,
    );
    assert.equal(rows[0].n, DEFAULT_CATEGORIES.length);
    const methods = await app.db.query(
      `SELECT count(*)::int AS n FROM payment_method p JOIN app_user u ON u.household_id = p.household_id
       WHERE u.email = 'attente@exemple.test'`,
    );
    assert.equal(methods.rows[0].n, 0);
  });

  it('foyer existant : complété sans doublon, casse ignorée, ses propres noms gardés', async () => {
    const other = await setupAdmin(app, 'ancien@exemple.test', 'Ancien');
    const id = (await app.db.query("SELECT household_id FROM app_user WHERE email = 'ancien@exemple.test'")).rows[0].household_id;
    // Simule un foyer de la 0.3.0 : quelques références à lui, dont un nom proche d'un défaut.
    await app.db.query('DELETE FROM category WHERE household_id = $1', [id]);
    await app.db.query('DELETE FROM payment_method WHERE household_id = $1', [id]);
    await app.db.query("INSERT INTO category (household_id, name) VALUES ($1, 'loyer'), ($1, 'Vacances')", [id]);
    await app.db.query("INSERT INTO payment_method (household_id, name) VALUES ($1, 'PAYPAL')", [id]);
    await (CODE_MIGRATIONS[0] as { run: (c: never) => Promise<void> }).run(app.db as never);
    const categories = await names('categories', other);
    assert.equal(categories.length, DEFAULT_CATEGORIES.length + 1);
    assert.ok(categories.includes('loyer') && !categories.includes('Loyer') && categories.includes('Vacances'));
    const methods = await names('payment-methods', other);
    assert.equal(methods.length, DEFAULT_PAYMENT_METHODS.length);
    assert.ok(methods.includes('PAYPAL') && !methods.includes('PayPal'));
  });

  it('relancer le préremplissage ne crée aucun doublon', async () => {
    const id = (await app.db.query("SELECT household_id FROM app_user WHERE email = 'ancien@exemple.test'")).rows[0].household_id;
    const before = (await app.db.query('SELECT count(*)::int AS n FROM category WHERE household_id = $1', [id])).rows[0].n;
    await seedReferences(app.db, id);
    await seedReferences(app.db, id);
    assert.equal((await app.db.query('SELECT count(*)::int AS n FROM category WHERE household_id = $1', [id])).rows[0].n, before);
  });

  it('étape appliquée une seule fois : un défaut supprimé ne revient pas au redémarrage', async () => {
    const id = (await app.db.query("SELECT household_id FROM app_user WHERE email = 'admin@exemple.test'")).rows[0].household_id;
    await app.db.query("DELETE FROM category WHERE household_id = $1 AND name = 'Streaming'", [id]);
    assert.deepEqual(await migrate(app.db), []);
    assert.ok(!(await names('categories')).includes('Streaming'));
  });
});

describe('types de revenu préremplis', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  before(async () => {
    app = await testApp();
    await setupAdmin(app);
  });
  after(() => app.close());

  const step = () => CODE_MIGRATIONS.find((m) => m.name === '008_types_revenu_par_defaut') as { run: (c: never) => Promise<void> } | undefined;
  const incomeTypes = async (id: string) =>
    (await app.db.query('SELECT name FROM income_type WHERE household_id = $1 ORDER BY name', [id])).rows.map((r: { name: string }) => r.name);

  it('la liste proposée', () => {
    assert.deepEqual([...DEFAULT_INCOME_TYPES], ['Salaire', 'Prime', 'Allocations', 'Retraite', 'Indemnités chômage', 'Loyer perçu']);
  });

  it('foyer existant : complété une fois, sans doublon, casse ignorée, ses noms et ses revenus gardés', async () => {
    await setupAdmin(app, 'revenus@exemple.test', 'Revenus');
    const id = (await app.db.query("SELECT household_id FROM app_user WHERE email = 'revenus@exemple.test'")).rows[0].household_id;
    // Foyer d'avant cette étape : ses propres types, dont un nom d'un défaut avec une autre casse.
    await app.db.query('DELETE FROM income_type WHERE household_id = $1', [id]);
    await app.db.query("INSERT INTO income_type (household_id, name) VALUES ($1, 'SALAIRE'), ($1, 'Dividendes')", [id]);
    const categories = (await app.db.query('SELECT count(*)::int AS n FROM category WHERE household_id = $1', [id])).rows[0].n;
    assert.ok(step(), 'étape 008 absente');
    await step()!.run(app.db as never);
    await step()!.run(app.db as never);
    const names = await incomeTypes(id);
    assert.equal(names.length, DEFAULT_INCOME_TYPES.length + 1);
    assert.ok(names.includes('SALAIRE') && !names.includes('Salaire') && names.includes('Dividendes'));
    assert.equal((await app.db.query('SELECT count(*)::int AS n FROM category WHERE household_id = $1', [id])).rows[0].n, categories, 'catégories non touchées');
  });

  it('étape appliquée une seule fois : un type supprimé ne revient pas au redémarrage', async () => {
    const id = (await app.db.query("SELECT household_id FROM app_user WHERE email = 'admin@exemple.test'")).rows[0].household_id;
    await app.db.query("DELETE FROM income_type WHERE household_id = $1 AND name = 'Prime'", [id]);
    assert.deepEqual(await migrate(app.db), []);
    assert.ok(!(await incomeTypes(id)).includes('Prime'));
  });
});
