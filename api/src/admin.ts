// Commandes de la personne qui héberge (#60). Aucune ne lit les données financières.
import { revokeAccess } from './sessions.ts';
import { hashPassword } from './auth.ts';
import { seedReferences } from './defaults.ts';
import { transaction, type Db } from './db.ts';
import type { Mode } from './mode.ts';
import { groupedSecret } from './secrets.ts';
import { issueToken } from './tokens.ts';
import { isPlausibleEmail } from './text.ts';
import { normalizeEmail, type UserRow } from './users.ts';
import type { MailService } from './mail/service.ts';

/** Compte désigné par son pseudo ou son adresse, désactivé ou non. */
async function account(db: Pick<Db, 'query'>, identifier: string): Promise<UserRow> {
  const value = normalizeEmail(identifier);
  const column = value.includes('@') ? 'email' : 'username';
  const { rows } = await db.query<UserRow>(`SELECT * FROM app_user WHERE lower(${column}) = $1`, [value]);
  if (!rows[0]) throw new Error('Aucun compte pour ce pseudo ou cette adresse.');
  return rows[0];
}

/**
 * Attribue une adresse à un compte. Elle est considérée vérifiée : c'est l'administrateur du
 * serveur qui l'atteste. Le mot de passe, le rôle et les données du compte ne changent pas.
 */
export async function setEmail(db: Db, identifier: string, rawEmail: string): Promise<string> {
  const email = rawEmail.trim();
  if (!isPlausibleEmail(email)) throw new Error('Adresse mail invalide.');
  const user = await account(db, identifier);
  const taken = await db.query('SELECT 1 FROM app_user WHERE lower(email) = $1 AND id <> $2', [
    normalizeEmail(email),
    user.id,
  ]);
  if (taken.rows.length > 0) throw new Error('Cette adresse est déjà utilisée par un autre compte.');
  await transaction(db, async (client) => {
    await client.query(
      `UPDATE app_user SET email = $2, email_verified_at = now(), pending_email = NULL, signup_pending = false
       WHERE id = $1`,
      [user.id, email],
    );
    await client.query('DELETE FROM email_token WHERE user_id = $1', [user.id]);
  });
  return user.id;
}

/** Lien d'invitation créé par la CLI : 7 jours (un mail d'invitation garde 72 h). */
export const HOUSEHOLD_INVITE_MINUTES = 7 * 24 * 60;

/** Adresse d'invitation validée et normalisée, ou erreur claire pour la CLI. */
function invitationEmail(raw: string): string {
  const email = raw.trim();
  if (!isPlausibleEmail(email)) throw new Error('Adresse mail invalide.');
  return normalizeEmail(email);
}

/**
 * Nouveau foyer en multi, sans inscription ni mail (#87) : foyer, admin en attente et jeton
 * d'invitation à usage unique. Le lien n'est pas composé ici (il dépend de l'adresse publique) ;
 * le jeton en clair est rendu une seule fois à la CLI.
 */
export async function createHousehold(
  db: Db,
  mode: Mode,
  name: string,
  rawEmail: string,
  secret = '',
): Promise<{ householdId: string; userId: string; token: string }> {
  if (mode !== 'multi') {
    throw new Error('Nouvel espace : mode multi seulement. En standalone, le premier lancement crée l’espace.');
  }
  const householdName = name.trim();
  if (householdName.length === 0 || householdName.length > 100) throw new Error('Nom de l’espace : 1 à 100 caractères.');
  const email = invitationEmail(rawEmail);
  return transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    const { rows: taken } = await client.query(
      'SELECT 1 FROM app_user WHERE lower(email) = $1 OR lower(pending_email) = $1',
      [email],
    );
    if (taken.length > 0) throw new Error('Cette adresse est déjà utilisée par un compte.');
    const { rows: households } = await client.query<{ id: string }>(
      `INSERT INTO household (name, currency, timezone) VALUES ($1, 'EUR', 'Europe/Paris') RETURNING id`,
      [householdName],
    );
    const householdId = (households[0] as { id: string }).id;
    await seedReferences(client, householdId, ['category', 'income_type']);
    const displayName = email.split('@')[0]?.slice(0, 100) || 'Admin';
    const { rows: users } = await client.query<{ id: string }>(
      `INSERT INTO app_user (household_id, username, pending_email, display_name, role, locale, signup_pending)
       VALUES ($1, NULL, $2, $3, 'admin', NULL, false) RETURNING id`,
      [householdId, email, displayName],
    );
    const userId = (users[0] as { id: string }).id;
    const { token } = await issueToken(client, secret, userId, 'invite', false, email, HOUSEHOLD_INVITE_MINUTES);
    return { householdId, userId, token };
  });
}

/** Nouveau lien pour une invitation encore en attente ; l'ancien cesse de marcher. */
export async function renewInvitation(
  db: Db,
  mode: Mode,
  rawEmail: string,
  secret = '',
): Promise<{ userId: string; token: string }> {
  if (mode !== 'multi') throw new Error('Invitation : mode multi seulement.');
  const email = invitationEmail(rawEmail);
  return transaction(db, async (client) => {
    const { rows } = await client.query<UserRow>(
      `SELECT * FROM app_user
       WHERE (lower(email) = $1 OR lower(pending_email) = $1) AND password_hash IS NULL AND disabled_at IS NULL
       ORDER BY created_at LIMIT 1`,
      [email],
    );
    const user = rows[0];
    if (!user) throw new Error('Aucune invitation en attente pour cette adresse.');
    const address = normalizeEmail(user.pending_email ?? email);
    const { token } = await issueToken(client, secret, user.id, 'invite', false, address, HOUSEHOLD_INVITE_MINUTES);
    return { userId: user.id, token };
  });
}

/** Mot de passe provisoire (chez soi), sessions et liens révoqués. Renvoyé une seule fois. */
export async function resetPassword(db: Db, mode: Mode, identifier: string): Promise<{ id: string; password: string }> {
  if (mode !== 'standalone') {
    throw new Error('Mot de passe provisoire : mode standalone seulement. En multi : « Mot de passe oublié ».');
  }
  const user = await account(db, identifier);
  const password = groupedSecret();
  const hash = await hashPassword(password);
  await transaction(db, async (client) => {
    await client.query('UPDATE app_user SET password_hash = $2, must_change_password = true WHERE id = $1', [
      user.id,
      hash,
    ]);
    await revokeAccess(client, user.id);
    await client.query('DELETE FROM email_token WHERE user_id = $1', [user.id]);
  });
  return { id: user.id, password };
}

export async function enableUser(db: Db, identifier: string): Promise<string> {
  const user = await account(db, identifier);
  await db.query('UPDATE app_user SET disabled_at = NULL WHERE id = $1', [user.id]);
  return user.id;
}

/** Change le rôle, sans jamais retirer au foyer son dernier admin actif. */
export async function setRole(db: Db, identifier: string, role: string): Promise<string> {
  if (role !== 'admin' && role !== 'user') throw new Error('Rôle : admin ou user.');
  const user = await account(db, identifier);
  await transaction(db, async (client) => {
    await client.query('SELECT id FROM household WHERE id = $1 FOR UPDATE', [user.household_id]);
    const current = await account(client, identifier);
    if (current.id !== user.id) throw new Error('Le compte a changé pendant la commande.');
    if (role === 'user' && current.role === 'admin') {
      const { rows } = await client.query(
        `SELECT 1 FROM app_user WHERE household_id = $1 AND role = 'admin' AND disabled_at IS NULL
           AND password_hash IS NOT NULL AND id <> $2 LIMIT 1`,
        [user.household_id, user.id],
      );
      if (rows.length === 0) throw new Error('Dernier admin actif de l’espace : rôle inchangé.');
    }
    await client.query('UPDATE app_user SET role = $2 WHERE id = $1', [user.id, role]);
  });
  return user.id;
}

/** Une ligne par compte, colonnes séparées par des tabulations. */
export async function listUsers(db: Db): Promise<string[]> {
  const { rows } = await db.query<UserRow & { household_name: string }>(
    `SELECT u.*, h.name AS household_name FROM app_user u JOIN household h ON h.id = u.household_id
     ORDER BY h.created_at, h.id, u.created_at, u.id`,
  );
  const state = (row: UserRow) => {
    if (row.disabled_at) return 'désactivé';
    if (row.signup_pending) return 'inscription en attente';
    return row.password_hash ? 'actif' : 'invité';
  };
  // Tabulations et sauts de ligne retirés : un nom ne peut pas imiter une autre ligne.
  const cell = (value: string | null) => (value ?? '-').replace(/\p{Cc}/gu, ' ');
  return [
    ['pseudo', 'nom', 'adresse', 'rôle', 'état', 'espace'].join('\t'),
    ...rows.map((row) =>
      [row.username, row.display_name, row.email ?? row.pending_email, row.role, state(row), row.household_name]
        .map(cell)
        .join('\t'),
    ),
  ];
}

// --- Commandes d'exploitation (#55) : comptes, foyers en nombre et état du service. Aucune ne lit
// d'abonnement, de montant ni de revenu.

/** Ligne de journal d'une écriture : action et identifiant interne du compte, aucune donnée personnelle. */
export function auditLine(action: string, accountId: string | null, detail: Record<string, string | number> = {}): string {
  return JSON.stringify({ time: new Date().toISOString(), source: 'cli', action, account: accountId, ...detail });
}

/** Chiffres du service. Les mails ne sont gardés que 24 h (limite d'envoi) : on ne voit qu'un jour. */
export async function serviceStats(db: Db): Promise<string[]> {
  const { rows: [counts] } = await db.query<Record<string, number>>(
    `SELECT
       (SELECT count(*)::int FROM household) AS households,
       (SELECT count(*)::int FROM app_user) AS accounts,
       (SELECT count(*)::int FROM app_user WHERE disabled_at IS NULL AND NOT signup_pending AND password_hash IS NOT NULL) AS active,
       (SELECT count(*)::int FROM app_user WHERE disabled_at IS NULL AND (email_verified_at IS NOT NULL)) AS verified,
       (SELECT count(*)::int FROM app_user WHERE signup_pending AND disabled_at IS NULL) AS pending_signups,
       (SELECT count(*)::int FROM app_user WHERE password_hash IS NULL AND disabled_at IS NULL) AS invited,
       (SELECT count(*)::int FROM app_user WHERE disabled_at IS NOT NULL) AS disabled,
       (SELECT count(*)::int FROM session WHERE expires_at > now()) AS sessions`,
  );
  const mails = await db.query<{ purpose: string; n: number }>(
    "SELECT purpose, count(*)::int AS n FROM mail_log WHERE created_at > now() - interval '24 hours' GROUP BY purpose ORDER BY purpose",
  );
  const c = counts as Record<string, number>;
  return [
    `espaces\t${c.households}`,
    `comptes\t${c.accounts}`,
    `  actifs\t${c.active}`,
    `  adresse validée\t${c.verified}`,
    `  inscriptions en attente\t${c.pending_signups}`,
    `  invités sans mot de passe\t${c.invited}`,
    `  désactivés\t${c.disabled}`,
    `sessions ouvertes\t${c.sessions}`,
    `mails envoyés (24 h)\t${mails.rows.reduce((total, row) => total + row.n, 0)}`,
    ...mails.rows.map((row) => `  ${row.purpose}\t${row.n}`),
  ];
}

/** État d'un compte, sans son contenu : ni abonnement, ni montant, ni revenu. */
export async function showUser(db: Db, identifier: string): Promise<string[]> {
  const user = await account(db, identifier);
  const { rows: [extra] } = await db.query<{ last_session: Date | null; members: number }>(
    `SELECT (SELECT max(last_used_at) FROM session WHERE user_id = $1) AS last_session,
            (SELECT count(*)::int FROM app_user WHERE household_id = $2) AS members`,
    [user.id, user.household_id],
  );
  const created = (await db.query<{ created_at: Date }>('SELECT created_at FROM app_user WHERE id = $1', [user.id])).rows[0]?.created_at;
  const state = user.disabled_at ? 'désactivé' : user.signup_pending ? 'inscription en attente' : user.password_hash ? 'actif' : 'invité';
  return [
    `compte\t${user.id}`,
    `pseudo\t${user.username ?? '-'}`,
    `rôle\t${user.role}`,
    `état\t${state}`,
    `adresse validée\t${user.email_verified_at ? 'oui' : 'non'}`,
    `adresse en attente\t${user.pending_email ? 'oui' : 'non'}`,
    `mot de passe provisoire\t${user.must_change_password ? 'oui' : 'non'}`,
    `créé le\t${created?.toISOString() ?? '-'}`,
    `dernière session\t${extra?.last_session?.toISOString() ?? 'aucune'}`,
    `espace\t${user.household_id}`,
    `membres de l’espace\t${extra?.members ?? 0}`,
  ];
}

/**
 * Désactive un compte et ferme tous ses accès : sessions et jetons personnels (#67). Contrairement à
 * l'app, l'exploitant peut désactiver le dernier admin d'un foyer (abus) : le foyer reste alors sans
 * admin actif jusqu'à user enable. Les jetons sont supprimés, pas suspendus : réactiver ne les rend pas.
 */
export async function disableUser(db: Db, identifier: string): Promise<{ id: string; sessions: number; tokens: number }> {
  const user = await account(db, identifier);
  return transaction(db, async (client) => {
    await client.query('UPDATE app_user SET disabled_at = COALESCE(disabled_at, now()) WHERE id = $1', [user.id]);
    return { id: user.id, ...(await revokeAccess(client, user.id)) };
  });
}

/** Ferme tous les accès d'un compte : sessions de tous ses appareils et jetons personnels (#67). */
export async function revokeSessions(db: Db, identifier: string): Promise<{ id: string; sessions: number; tokens: number }> {
  const user = await account(db, identifier);
  return transaction(db, async (client) => ({ id: user.id, ...(await revokeAccess(client, user.id)) }));
}

export type ResendKind = 'verify-email' | 'confirm-email' | 'reset-password';

/**
 * Renvoie le mail utile selon l'état du compte, avec les limites habituelles (3 par heure et par
 * adresse) : validation d'inscription, confirmation d'adresse, sinon mot de passe oublié.
 */
export async function resendMail(db: Db, mode: Mode, identifier: string, mail: MailService | null): Promise<{ id: string; kind: ResendKind }> {
  if (!mail) throw new Error('Mails non configurés (SMTP_HOST absent) : aucun mail ne peut partir.');
  const user = await account(db, identifier);
  if (user.disabled_at) throw new Error('Compte désactivé : aucun mail envoyé.');
  let kind: ResendKind;
  if (user.signup_pending && user.email) {
    kind = 'verify-email';
    mail.resendVerification(user.email);
  } else if (user.pending_email || (user.email && !user.email_verified_at)) {
    kind = 'confirm-email';
    mail.confirmEmail(user.id);
  } else if (user.email) {
    kind = 'reset-password';
    mail.forgotPassword(mode, user.email);
  } else {
    throw new Error('Compte sans adresse : aucun mail possible.');
  }
  await mail.idle();
  return { id: user.id, kind };
}
