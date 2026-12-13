import { createHmac, randomInt } from 'node:crypto';
import type pg from 'pg';
import { hashToken, newToken, safeEqual } from './auth.ts';
import { transaction } from './db.ts';

export type TokenPurpose = 'verify_email' | 'reset_password' | 'invite';

/** Durées de vie validées (relecture de !23). */
export const TOKEN_TTL_MINUTES: Record<TokenPurpose, number> = {
  verify_email: 30,
  reset_password: 30,
  invite: 72 * 60,
};
export const MAX_CODE_ATTEMPTS = 5;

type Client = pg.Pool | pg.PoolClient;

/** Code à 6 chiffres haché avec KALENDE_SECRET : une fuite de la base ne suffit pas à le retrouver. */
export function hashCode(secret: string, userId: string, code: string): string {
  return createHmac('sha256', secret).update(`${userId}:${code}`).digest('hex');
}

/**
 * Nouveau jeton pour un compte et un usage ; le précédent non utilisé est supprimé
 * (un nouveau mail invalide l'ancien). Renvoie le jeton et, si demandé, le code, en clair :
 * ils ne vivent que le temps de composer le mail.
 */
export async function issueToken(
  db: Client,
  secret: string,
  userId: string,
  purpose: TokenPurpose,
  withCode = false,
  /** Adresse à laquelle le lien part : la seule que son usage prouve. */
  email: string | null = null,
  /** Durée propre à ce jeton ; par défaut celle de son usage (invitation par mail : 72 h). */
  ttlMinutes: number = TOKEN_TTL_MINUTES[purpose],
): Promise<{ token: string; code: string | null }> {
  const token = newToken();
  const code = withCode ? String(randomInt(0, 1_000_000)).padStart(6, '0') : null;
  async function replace(client: pg.PoolClient) {
    // Toujours verrouiller le compte avant ses jetons, y compris sans ancien lien.
    await lockTokenAccount(client, userId);
    await client.query('DELETE FROM email_token WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL', [userId, purpose]);
    await client.query(
      `INSERT INTO email_token (user_id, purpose, token_hash, code_hash, expires_at, email)
       VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5), $6)`,
      [userId, purpose, hashToken(token), code ? hashCode(secret, userId, code) : null, ttlMinutes, email],
    );
  }
  if ('release' in db) await replace(db);
  else await transaction(db, replace);
  return { token, code };
}

interface TokenRow {
  id: string;
  user_id: string;
  purpose: TokenPurpose;
  /** null pour un jeton émis avant la 0.4 : envoyé à l'adresse du compte. */
  email: string | null;
}

async function lockTokenAccount(client: pg.PoolClient, userId: string): Promise<void> {
  await client.query('SELECT id FROM app_user WHERE id = $1 FOR UPDATE', [userId]);
}

/** Lit un jeton de lien valide sans le consommer (aperçu avant confirmation) ; null sinon. */
export async function peekToken(db: Client, token: string, purposes: TokenPurpose[]): Promise<TokenRow | null> {
  const { rows } = await db.query<TokenRow>(
    `SELECT id, user_id, purpose, email FROM email_token
     WHERE token_hash = $1 AND purpose = ANY($2::text[]) AND used_at IS NULL AND expires_at > now()`,
    [hashToken(token), purposes],
  );
  return rows[0] ?? null;
}

/** Consomme un jeton de lien valide (usage unique, non expiré) ; null sinon. */
export async function consumeToken(db: pg.PoolClient, token: string, purposes: TokenPurpose[]): Promise<TokenRow | null> {
  const hash = hashToken(token);
  // Verrouille d'abord le compte. Le jeton est revérifié ensuite, car il peut avoir changé
  // pendant l'attente du verrou.
  const owner = await db.query(
    `SELECT id FROM app_user WHERE id = (
       SELECT user_id FROM email_token WHERE token_hash = $1 AND purpose = ANY($2::text[])
         AND used_at IS NULL AND expires_at > now()
     ) FOR UPDATE`,
    [hash, purposes],
  );
  if (!owner.rowCount) return null;
  const { rows } = await db.query<TokenRow>(
    `UPDATE email_token SET used_at = now()
     WHERE token_hash = $1 AND purpose = ANY($2::text[]) AND used_at IS NULL AND expires_at > now()
     RETURNING id, user_id, purpose, email`,
    [hash, purposes],
  );
  return rows[0] ?? null;
}

/**
 * Consomme le code d'un compte s'il est juste. Un code faux compte un essai ; au 5e,
 * le code est invalidé. Le lien de réinitialisation reste utilisable.
 */
export async function consumeCode(
  db: pg.PoolClient,
  secret: string,
  userId: string,
  purpose: TokenPurpose,
  code: string,
): Promise<TokenRow | null> {
  await lockTokenAccount(db, userId);
  const { rows } = await db.query<TokenRow & { code_hash: string; attempts: number }>(
    `SELECT id, user_id, purpose, email, code_hash, attempts FROM email_token
     WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now() AND code_hash IS NOT NULL
     FOR UPDATE`,
    [userId, purpose],
  );
  const row = rows[0];
  if (!row) return null;
  if (safeEqual(row.code_hash, hashCode(secret, userId, code))) {
    await db.query('UPDATE email_token SET used_at = now() WHERE id = $1', [row.id]);
    return { id: row.id, user_id: row.user_id, purpose: row.purpose, email: row.email };
  }
  const attempts = row.attempts + 1;
  await db.query(
    `UPDATE email_token SET attempts = $2::int,
       used_at = CASE WHEN $2::int >= $3::int AND purpose <> 'reset_password' THEN now() END,
       code_hash = CASE WHEN $2::int >= $3::int AND purpose = 'reset_password' THEN NULL ELSE code_hash END
     WHERE id = $1`,
    [row.id, attempts, MAX_CODE_ATTEMPTS],
  );
  return null;
}
