// Limite d'essais par compte (#75) : en plus de la limite par adresse IP, 10 échecs en 15 minutes
// bloquent le compte visé jusqu'à la fin de la fenêtre. Un identifiant sans compte est compté de la
// même façon (rien ne dit si un compte existe) ; seule son empreinte est gardée.
import { createHash } from 'node:crypto';
import type { Db } from './db.ts';
import { ApiError } from './problem.ts';
import { normalizeEmail, type UserRow } from './users.ts';

export const MAX_LOGIN_FAILURES = 10;
export const LOGIN_WINDOW_MINUTES = 15;

type Client = Pick<Db, 'query'>;

/** Clé du compteur : le compte s'il existe (pseudo ou adresse, même compteur), sinon l'identifiant saisi. */
export const failureKey = (user: Pick<UserRow, 'id'> | undefined, identifier: string) =>
  user ? `user:${user.id}` : `id:${createHash('sha256').update(normalizeEmail(identifier)).digest('hex')}`;

/** 429 too_many_attempts si la fenêtre est pleine ; Retry-After en secondes. */
export async function assertNotLocked(db: Client, key: string, setRetryAfter?: (seconds: number) => void): Promise<void> {
  const { rows } = await db.query<{ wait: number }>(
    `SELECT ceil(extract(epoch FROM first_at + make_interval(mins => $3) - now()))::int AS wait
     FROM login_failure WHERE key = $1 AND failures >= $2 AND first_at > now() - make_interval(mins => $3)`,
    [key, MAX_LOGIN_FAILURES, LOGIN_WINDOW_MINUTES],
  );
  const row = rows[0];
  if (!row) return;
  setRetryAfter?.(Math.max(1, row.wait));
  throw new ApiError(429, 'too_many_attempts');
}

/** Un échec de plus ; la fenêtre repart si la précédente est close. */
export async function recordFailure(db: Client, key: string): Promise<void> {
  await db.query(
    `INSERT INTO login_failure (key, failures, first_at) VALUES ($1, 1, now())
     ON CONFLICT (key) DO UPDATE SET
       failures = CASE WHEN login_failure.first_at > now() - make_interval(mins => $2) THEN login_failure.failures + 1 ELSE 1 END,
       first_at = CASE WHEN login_failure.first_at > now() - make_interval(mins => $2) THEN login_failure.first_at ELSE now() END`,
    [key, LOGIN_WINDOW_MINUTES],
  );
}

export async function clearFailures(db: Client, key: string): Promise<void> {
  await db.query('DELETE FROM login_failure WHERE key = $1', [key]);
}
