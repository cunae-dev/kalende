import type { Db } from './db.ts';
import type { MailService } from './mail/service.ts';
import type { Mode } from './mode.ts';

export interface UserRow {
  id: string;
  household_id: string;
  email: string | null;
  email_verified_at: Date | null;
  /** Adresse pas encore confirmée : changement demandé ou invitation. */
  pending_email: string | null;
  /** Inscription publique pas encore validée. */
  signup_pending: boolean;
  /** Identifiant en mode standalone ; ignoré en multi. */
  username: string | null;
  display_name: string;
  /** Vide pour un membre invité qui n'a pas encore choisi son mot de passe. */
  password_hash: string | null;
  /** Mot de passe provisoire à remplacer. */
  must_change_password: boolean;
  role: 'admin' | 'user';
  disabled_at: Date | null;
  /** Langue choisie (#83) ; null : jamais choisie, français par défaut. */
  locale: string | null;
}

export interface Session {
  id: string;
  user: UserRow;
  /** Requête faite avec un jeton personnel (#67) ; absent pour une session de l'app. */
  token?: { id: string; scope: 'read' | 'write' };
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    now: () => Date;
    mail: MailService | null;
    ratesEnabled: boolean;
    mode: Mode;
  }
  interface FastifyRequest {
    session: Session | null;
  }
  interface FastifyContextConfig {
    /** Route accessible sans jeton. */
    public?: boolean;
  }
}

/** Compte tel que rendu par l'API ; le mode multi ne montre aucun pseudo. */
export function toUser(row: UserRow, mode: Mode) {
  return {
    id: row.id,
    username: mode === 'multi' ? null : row.username,
    email: row.email,
    emailVerified: row.email_verified_at !== null,
    pendingEmail: row.pending_email,
    displayName: row.display_name,
    role: row.role,
    disabled: row.disabled_at !== null,
    passwordSet: row.password_hash !== null,
    mustChangePassword: row.must_change_password,
    locale: row.locale,
  };
}

/** Foyer de la session : seule source du foyer, jamais un paramètre de la requête. */
export function householdOf(request: { session: Session | null }): string {
  if (!request.session) throw new Error('route sans session');
  return request.session.user.household_id;
}

/** Adresse mail normalisée pour la recherche : espaces retirés, minuscules. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const sameEmail = (a: string | null, b: string | null) =>
  a !== null && b !== null && normalizeEmail(a) === normalizeEmail(b);

/**
 * Compte désigné par un identifiant de connexion : une adresse (avec @) ou, en standalone, un pseudo.
 * En multi, seule l'adresse compte.
 */
export async function findByIdentifier(db: Pick<Db, 'query'>, mode: Mode, identifier: string): Promise<UserRow | undefined> {
  const value = normalizeEmail(identifier);
  const column = mode === 'multi' || value.includes('@') ? 'email' : 'username';
  const { rows } = await db.query<UserRow>(
    `SELECT * FROM app_user WHERE lower(${column}) = $1 AND disabled_at IS NULL`,
    [value],
  );
  return rows[0];
}

/** Contrainte d'unicité violée (code PostgreSQL 23505) : son nom, sinon null. */
export function uniqueViolation(error: unknown): string | null {
  const { code, constraint } = error as { code?: string; constraint?: string };
  return code === '23505' ? (constraint ?? '') : null;
}
