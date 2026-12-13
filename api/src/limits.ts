// Plafonds par foyer (#75) : un compte ne peut pas remplir la base ni le disque. Valeurs larges pour
// un foyer, même très organisé ; au-delà, 409 limit_reached sur le champ de la ressource.
import type { Db } from './db.ts';
import type pg from 'pg';
import { ApiError } from './problem.ts';

export const LIMITS = {
  /** Abonnements et revenus ensemble. */
  entries: 1000,
  /** Par liste : catégories, moyens de paiement, types de revenu. */
  references: 200,
  /** Révisions (changements de prix) d'un abonnement ou d'un revenu. */
  revisions: 500,
  /** Comptes du foyer, invités compris. */
  members: 50,
  /** Icônes du foyer, en octets au total. */
  iconBytes: 50 * 1024 * 1024,
} as const;

/** Débit des routes connectées : requêtes par minute et par compte (par adresse IP sans session). */
export const API_RATE_LIMIT = { max: 300, timeWindow: '1 minute' } as const;

export const limitReached = (field: string, limit: number) =>
  new ApiError(409, 'limit_reached', [{ field, code: 'limit_reached', message: `${limit} au plus`, params: { limit } }]);

type Client = Db | pg.PoolClient;

/** Refuse un ajout qui dépasserait le plafond (compte fait juste avant l'insertion). */
export async function assertBelow(db: Client, field: string, limit: number, sql: string, params: unknown[]): Promise<void> {
  const { rows } = await db.query<{ n: number }>(sql, params);
  if ((rows[0]?.n ?? 0) >= limit) throw limitReached(field, limit);
}
