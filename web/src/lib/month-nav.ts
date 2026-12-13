// Navigation par mois sur la carte du mois (#109). Les mois sont au format AAAA-MM.
// Avant : jusqu'au premier mois où le foyer a une entrée (abonnement ou revenu), jamais après le
// mois courant. Après : un an de prévisions au-delà du mois courant.
import type { MonthTotal } from './api.ts';
import { shiftMonth } from './month-view.ts';

/** Mois de prévision accessibles après le mois courant. */
export const FORECAST_MONTHS = 12;

export interface MonthBounds {
  first: string;
  last: string;
}

/** Bornes à partir des dates de début des entrées (AAAA-MM-JJ) et du mois courant. */
export function monthBounds(current: string, startDates: readonly string[]): MonthBounds {
  const earliest = startDates
    .map((date) => date.slice(0, 7))
    .filter((month) => month < current)
    .sort((a, b) => a.localeCompare(b))[0];
  return { first: earliest ?? current, last: shiftMonth(current, FORECAST_MONTHS) };
}

export function clampMonth(month: string, { first, last }: MonthBounds) {
  return month < first ? first : month > last ? last : month;
}

export function canGo(month: string, delta: -1 | 1, bounds: MonthBounds) {
  return delta < 0 ? month > bounds.first : month < bounds.last;
}

/** Mois voisin, sans sortir des bornes. */
export function stepMonth(month: string, delta: -1 | 1, bounds: MonthBounds) {
  return clampMonth(shiftMonth(month, delta), bounds);
}

/**
 * Mois sans aucune échéance. GET /stats/monthly renvoie déjà des zéros pour chaque mois demandé : ce
 * repli ne sert que si une réponse arrivait vide (serveur plus ancien ou autre), pour afficher des zéros.
 */
export function emptyMonth(month: string, currency: string, limitCents: number | null): MonthTotal {
  return {
    month, currency, expenseCents: 0, incomeCents: 0, limitCents,
    overLimit: false, approximate: false, rateDate: null, missingRates: false,
  };
}
