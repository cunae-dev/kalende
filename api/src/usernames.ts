// Pseudo des comptes qui n'en ont pas, en mode standalone (comptes créés en 0.3).
import { transaction, type Db } from './db.ts';

const EDGE = new Set(['.', '_', '-']);
const MAX_BASE = 40;

function trimEdges(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && EDGE.has(value[start] as string)) start += 1;
  while (end > start && EDGE.has(value[end - 1] as string)) end -= 1;
  return value.slice(start, end);
}

function slug(text: string): string {
  const ascii = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  return trimEdges(trimEdges(ascii).slice(0, MAX_BASE));
}

/** Nom affiché, sinon début de l'adresse, sinon « membre ». */
export function usernameBase(displayName: string, email: string | null): string {
  for (const source of [displayName, email?.split('@')[0] ?? '']) {
    const base = slug(source);
    if (base.length >= 3) return base;
  }
  return 'membre';
}

/** Attribue un pseudo à chaque compte sans pseudo, du plus ancien au plus récent. Renvoie leur nombre. */
export async function fillUsernames(db: Db): Promise<number> {
  return transaction(db, async (client) => {
    await client.query('LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await client.query<{ id: string; display_name: string; email: string | null }>(
      'SELECT id, display_name, email FROM app_user WHERE username IS NULL ORDER BY created_at, id',
    );
    if (rows.length === 0) return 0;
    const existing = await client.query<{ name: string }>(
      'SELECT lower(username) AS name FROM app_user WHERE username IS NOT NULL',
    );
    const taken = new Set(existing.rows.map((row) => row.name));
    for (const user of rows) {
      const base = usernameBase(user.display_name, user.email);
      let username = base;
      let suffix = 1;
      while (taken.has(username)) {
        suffix += 1;
        username = `${base}-${suffix}`;
      }
      taken.add(username);
      await client.query('UPDATE app_user SET username = $2 WHERE id = $1', [user.id, username]);
    }
    return rows.length;
  });
}
