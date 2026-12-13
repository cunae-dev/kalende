// Bases 0.2 et 0.3 reconstituées par leurs migrations, pour les tests de mise à jour.
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashPassword, hashToken } from '../src/auth.ts';
import { createDb, type Db } from '../src/db.ts';
import { CODE_MIGRATIONS } from '../src/defaults.ts';
import { migrate } from '../src/migrate.ts';
import { PASSWORD } from './helpers.ts';

/** Base vide avec les seules migrations des fichiers donnés (étapes en code : celles d'avant la 0.4). */
export async function oldBase(files: string[], steps = CODE_MIGRATIONS.filter((s) => s.name < '006')): Promise<Db> {
  const db = createDb(process.env.DATABASE_URL);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  const dir = await mkdtemp(join(tmpdir(), 'kalende-old-'));
  try {
    for (const file of files) await copyFile(new URL(`../migrations/${file}`, import.meta.url), join(dir, file));
    await migrate(db, pathToFileURL(`${dir}/`), steps);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return db;
}

const V03 = ['001_initial.sql', '002_multi_foyer.sql', '003_jetons_mails.sql', '005_icone_abonnement.sql'];

/** Base 0.3 : le compte d'app.kalende.fr, un second foyer, un invité et une inscription en attente. */
export async function base03(): Promise<Db> {
  const db = await oldBase(V03);
  const hash = await hashPassword(PASSWORD);
  const household = async (name: string) =>
    (await db.query("INSERT INTO household (name, currency, timezone) VALUES ($1, 'EUR', 'Europe/Paris') RETURNING id", [name]))
      .rows[0].id as string;
  const user = (h: string, username: string | null, email: string | null, verified: boolean, name: string, password: string | null, role: string, age: number) =>
    db.query(
      `INSERT INTO app_user (household_id, username, email, email_verified_at, display_name, password_hash, role, created_at)
       VALUES ($1, $2, $3, CASE WHEN $4 THEN now() END, $5, $6, $7, now() - make_interval(days => $8)) RETURNING id`,
      [h, username, email, verified, name, password, role, age],
    );
  const home = await household('Maison');
  await user(home, 'ninon', 'ninon@exemple.test', true, 'Ninon', hash, 'admin', 90);
  await user(home, null, 'eloise@exemple.test', true, 'Éloïse Dupont', hash, 'user', 60);
  await user(home, null, 'al.martin@exemple.test', true, 'Al', hash, 'user', 50);
  await user(home, null, 'autre.ninon@exemple.test', true, 'NINON', hash, 'user', 40);
  const invited = await user(home, null, 'invite@exemple.test', false, 'Invité', null, 'user', 30);
  await db.query(
    "INSERT INTO email_token (user_id, purpose, token_hash, expires_at) VALUES ($1, 'invite', $2, now() + interval '1 day')",
    [invited.rows[0].id, hashToken('jeton-invitation-0.3')],
  );
  await db.query(
    `INSERT INTO recurring_entry (direction, name, currency, household_id) VALUES ('expense', 'Vidéo', 'EUR', $1);`,
    [home],
  );
  await db.query(
    `INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date)
       SELECT id, '2027-01-15', 1000, 'month', 1, '2027-01-15' FROM recurring_entry`,
  );
  const pending = await user(await household('En attente'), null, 'attente@exemple.test', false, 'Attente', hash, 'admin', 1);
  await db.query(
    "INSERT INTO email_token (user_id, purpose, token_hash, expires_at) VALUES ($1, 'verify_email', $2, now() + interval '10 minutes')",
    [pending.rows[0].id, hashToken('jeton-validation-0.3')],
  );
  return db;
}

