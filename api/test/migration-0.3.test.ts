import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { hashPassword } from '../src/auth.ts';
import { createDb, type Db } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';
import { PASSWORD, testApp } from './helpers.ts';

// Migration 002 sur une base 0.2 réelle (app.kalende.fr : un foyer, des comptes sans adresse).
describe('migration 0.2 → 0.3 des données existantes', () => {
  let db: Db;
  before(async () => {
    db = createDb(process.env.DATABASE_URL);
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    const dir = await mkdtemp(join(tmpdir(), 'kalende-001-'));
    try {
      await copyFile(new URL('../migrations/001_initial.sql', import.meta.url), join(dir, '001_initial.sql'));
      await migrate(db, pathToFileURL(dir + '/'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    await db.query(
      `INSERT INTO household (id, name, currency, timezone, monthly_limit_cents) VALUES (1, 'Maison', 'EUR', 'Europe/Paris', 5000);
       INSERT INTO category (name) VALUES ('streaming');
       INSERT INTO income_type (name) VALUES ('Salaire');`,
    );
    await db.query(
      "INSERT INTO app_user (username, display_name, password_hash, role) VALUES ('ninon', 'Ninon', $1, 'admin')",
      [await hashPassword(PASSWORD)],
    );
    await db.query(
      `INSERT INTO recurring_entry (direction, name, currency, category_id) SELECT 'expense', 'Vidéo', 'EUR', id FROM category;
       INSERT INTO recurring_entry (direction, name, currency, income_type_id, user_id)
         SELECT 'income', 'Salaire', 'EUR', t.id, u.id FROM income_type t, app_user u;
       INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date)
         SELECT id, '2027-01-15', 1000, 'month', 1, '2027-01-15' FROM recurring_entry;`,
    );
    assert.deepEqual(await migrate(db), ['002_multi_foyer.sql', '003_jetons_mails.sql', '004_references_par_defaut', '005_icone_abonnement.sql', '006_comptes.sql', '007_mode.sql', '008_types_revenu_par_defaut', '009_taux_de_change.sql', '010_langue.sql', '011_demo.sql', '012_modes.sql', '013_securite.sql', '014_jetons.sql', '015_pro_perso.sql', '016_index_quota_icones.sql', '017_index_references_et_nettoyage.sql', '018_webhook_notifications.sql', '019_langues.sql']);
  });
  after(() => db.end());

  it('toutes les données sont rattachées au foyer existant, qui reçoit un uuid', async () => {
    const { rows } = await db.query(
      `SELECT h.id::text ~ '^[0-9a-f-]{36}$' AS uuid, h.name, h.monthly_limit_cents,
              (SELECT count(*)::int FROM app_user WHERE household_id = h.id) AS users,
              (SELECT count(*)::int FROM category WHERE household_id = h.id) AS categories,
              (SELECT count(*)::int FROM income_type WHERE household_id = h.id) AS income_types,
              (SELECT count(*)::int FROM recurring_entry WHERE household_id = h.id) AS entries,
              (SELECT count(*)::int FROM revision) AS revisions
       FROM household h`,
    );
    assert.deepEqual(rows, [
      { uuid: true, name: 'Maison', monthly_limit_cents: 5000, users: 1, categories: 13, income_types: 6, entries: 2, revisions: 2 },
    ]);
  });

  it('le compte garde nom d’utilisateur, mot de passe et rôle ; sans adresse, il ne peut pas se connecter', async () => {
    const { rows } = await db.query('SELECT username, email, email_verified_at, role FROM app_user');
    assert.deepEqual(rows, [{ username: 'ninon', email: null, email_verified_at: null, role: 'admin' }]);
    const app = await testApp({ db: createDb(process.env.DATABASE_URL) });
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: 'ninon', password: PASSWORD },
      });
      assert.equal(response.statusCode, 401);
    } finally {
      await app.close();
    }
  });

  it('un nouveau foyer s’inscrit à côté sans rien voir du foyer migré', async () => {
    const other = createDb(process.env.DATABASE_URL);
    const app = await testApp({ db: other });
    try {
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: { email: 'n@exemple.test', password: PASSWORD, displayName: 'N', householdName: 'Neuf', currency: 'EUR', timezone: 'Europe/Paris' },
      });
      await app.db.query("UPDATE app_user SET email_verified_at = now(), signup_pending = false WHERE email = 'n@exemple.test'");
      const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: 'n@exemple.test', password: PASSWORD } });
      const headers = { authorization: `Bearer ${login.json().token}` };
      assert.deepEqual((await app.inject({ url: '/api/v1/commitments', headers })).json(), []);
      const names = (await app.inject({ url: '/api/v1/references/categories', headers })).json().map((r: { name: string }) => r.name);
      assert.ok(names.includes('Streaming') && !names.includes('streaming'), 'défauts du nouveau foyer, sans la catégorie du foyer migré');
    } finally {
      await app.close();
    }
  });
});
