import type { Db } from './db.ts';

/**
 * Nettoyage : sessions expirées, jetons expirés depuis un jour, journal d'envoi de plus de 24 h, et inscriptions
 * publiques jamais validées depuis 7 jours avec leur foyer resté vide. Aucun autre compte n'est visé.
 */
/** Lignes supprimées par catégorie (commande purge, #55). */
export interface PurgeCounts {
  sessions: number;
  apiTokens: number;
  loginFailures: number;
  emailTokens: number;
  mailLog: number;
  pendingSignups: number;
}

export async function purge(db: Db): Promise<PurgeCounts> {
  const count = async (sql: string) => (await db.query(sql)).rowCount ?? 0;
  const sessions = await count('DELETE FROM session WHERE expires_at < now()');
  const apiTokens = await count("DELETE FROM api_token WHERE expires_at < now() - interval '1 day'");
  const loginFailures = await count("DELETE FROM login_failure WHERE first_at < now() - interval '1 day'");
  const emailTokens = await count("DELETE FROM email_token WHERE expires_at < now() - interval '1 day'");
  const mailLog = await count("DELETE FROM mail_log WHERE created_at < now() - interval '24 hours'");
  const pendingSignups = await count(
    `WITH stale AS (
       DELETE FROM app_user u
       WHERE u.signup_pending AND u.created_at < now() - interval '7 days'
         AND NOT EXISTS (SELECT 1 FROM app_user o WHERE o.household_id = u.household_id AND o.id <> u.id)
         AND NOT EXISTS (SELECT 1 FROM recurring_entry e WHERE e.household_id = u.household_id)
       RETURNING household_id)
     DELETE FROM household WHERE id IN (SELECT household_id FROM stale)`,
  );
  return { sessions, apiTokens, loginFailures, emailTokens, mailLog, pendingSignups };
}
