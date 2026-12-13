// Jetons d'API (#113) : durées proposées à la création et état d'un jeton.
import type { ApiToken } from './api.ts';

export const expiryChoices = ['30', '90', '365', 'never'] as const;
export type ExpiryChoice = typeof expiryChoices[number];

/** Date d'expiration envoyée à l'API (ISO), ou null pour un jeton sans fin. */
export function expiryFromChoice(choice: ExpiryChoice, now: Date = new Date()): string | null {
  if (choice === 'never') return null;
  const end = new Date(now.getTime());
  end.setUTCDate(end.getUTCDate() + Number(choice));
  return end.toISOString();
}

/** Un jeton expiré reste listé (pour le révoquer) mais ne marche plus. */
export function tokenExpired(token: Pick<ApiToken, 'expiresAt'>, now: Date = new Date()) {
  return token.expiresAt !== null && Date.parse(token.expiresAt) <= now.getTime();
}
