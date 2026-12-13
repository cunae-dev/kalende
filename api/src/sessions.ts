import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { hashToken, newToken } from './auth.ts';
import type { Db } from './db.ts';
import type { Mode } from './mode.ts';
import { forbidden, unauthorized } from './problem.ts';
import { toUser, type UserRow } from './users.ts';

const SESSION_DAYS = 30;

/**
 * Ferme tout accès d'un compte : sessions de l'app et jetons personnels (#67). Appelé quand le mot
 * de passe change ou que le compte est désactivé : un accès volé ne survit pas.
 */
export async function revokeAccess(client: Pick<Db, 'query'>, userId: string): Promise<{ sessions: number; tokens: number }> {
  const sessions = (await client.query('DELETE FROM session WHERE user_id = $1', [userId])).rowCount ?? 0;
  const tokens = (await client.query('DELETE FROM api_token WHERE user_id = $1', [userId])).rowCount ?? 0;
  return { sessions, tokens };
}

/**
 * Verrouille l'espace de la session, ses comptes et la session, puis rend le compte et les autres
 * membres relus sous verrou : ce qui a été lu à l'authentification peut avoir changé pendant l'attente.
 * 401 si l'accès n'est plus valable ; 403 si le compte a changé d'espace : la demande visait l'ancien.
 * Ordre commun à toute l'API : espace, comptes par id, session. Le rôle reste à contrôler par l'appelant.
 * Sessions de l'app seulement : les routes qui l'appellent refusent déjà les jetons personnels.
 */
export async function lockActor(
  client: pg.PoolClient,
  session: NonNullable<FastifyRequest['session']>,
): Promise<{ actor: UserRow; others: UserRow[] }> {
  const { id: userId, household_id: householdId } = session.user;
  await client.query('SELECT id FROM household WHERE id = $1 FOR UPDATE', [householdId]);
  const { rows } = await client.query<UserRow>(
    'SELECT * FROM app_user WHERE id = $1 OR household_id = $2 ORDER BY id FOR UPDATE',
    [userId, householdId],
  );
  const actor = rows.find((row) => row.id === userId && row.disabled_at === null);
  // clock_timestamp() : now() daterait du début de la transaction, avant l'attente du verrou.
  const { rowCount: open } = await client.query(
    'SELECT 1 FROM session WHERE id = $1 AND user_id = $2 AND expires_at > clock_timestamp() FOR UPDATE',
    [session.id, userId],
  );
  if (!actor || !open) throw unauthorized();
  if (actor.household_id !== householdId) throw forbidden();
  return { actor, others: rows.filter((row) => row.id !== userId) };
}

/** Ouvre une session : jeton opaque rendu une fois, seule son empreinte est stockée. */
export async function openSession(db: Pick<Db, 'query'>, user: UserRow, mode: Mode) {
  const token = newToken();
  const { rows } = await db.query<{ expires_at: Date }>(
    `INSERT INTO session (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3)) RETURNING expires_at`,
    [user.id, hashToken(token), SESSION_DAYS],
  );
  return { token, expiresAt: (rows[0] as { expires_at: Date }).expires_at.toISOString(), user: toUser(user, mode) };
}
