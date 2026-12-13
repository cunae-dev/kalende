import { readdir, readFile } from 'node:fs/promises';
import type pg from 'pg';
import type { Db } from './db.ts';
import { CODE_MIGRATIONS } from './defaults.ts';

export interface CodeMigration {
  name: string;
  run(client: pg.PoolClient): Promise<void>;
}

const MIGRATIONS_DIR = new URL('../migrations/', import.meta.url);
// Clé arbitraire du verrou consultatif : deux instances ne migrent pas en même temps.
const LOCK_KEY = 4_217_000_001;

/**
 * Applique, dans l'ordre des noms, les fichiers .sql et les étapes en code pas encore appliqués.
 * Chacun tourne dans sa propre transaction. Renvoie les noms appliqués.
 * Les étapes en code ne s'appliquent qu'avec le dossier de migrations du projet.
 */
export async function migrate(
  db: Db,
  dir: URL = MIGRATIONS_DIR,
  steps: CodeMigration[] = dir === MIGRATIONS_DIR ? CODE_MIGRATIONS : [],
): Promise<string[]> {
  const sqlFiles = (await readdir(dir)).filter((name) => name.endsWith('.sql'));
  const byName = new Map(steps.map((step) => [step.name, step]));
  const files = [...sqlFiles, ...byName.keys()].sort((a, b) => a.localeCompare(b, 'en'));
  const client = await db.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migration (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migration');
    const done = new Set(rows.map((row) => row.name));
    for (const name of files) {
      if (done.has(name)) continue;
      const step = byName.get(name);
      const sql = step ? null : await readFile(new URL(name, dir), 'utf8');
      try {
        await client.query('BEGIN');
        if (step) await step.run(client);
        else await client.query(sql as string);
        await client.query('INSERT INTO schema_migration (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${name} échouée : ${(error as Error).message}`, { cause: error });
      }
      applied.push(name);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
  return applied;
}
