// Visite guidée (après l'accueil d'un nouveau foyer) : chaque étape met une zone de l'app en
// lumière, assombrit le reste et l'explique en deux phrases. Vue une fois par compte et par
// navigateur, comme l'accueil : aucun drapeau côté serveur.
import type { MessageKey } from './i18n/index.ts';
import type { Section } from './navigation.ts';
import { browserStorage } from './storage.ts';

export interface TourStep {
  id: string;
  /** Section à afficher avant de chercher la zone. */
  section: Section;
  /** Sélecteur CSS de la zone mise en lumière. */
  target: string;
  title: MessageKey;
  text: MessageKey;
}

export const tourSteps: readonly TourStep[] = [
  { id: 'commitments', section: 'accueil', target: '.subscriptions', title: 'tour.commitments.title', text: 'tour.commitments.text' },
  { id: 'incomes', section: 'revenus', target: 'section[aria-labelledby="incomes-title"]', title: 'tour.incomes.title', text: 'tour.incomes.text' },
];

export interface Box { top: number; left: number; width: number; height: number }

/**
 * Zone éclairée : la cible, élargie d'une marge, coupée à la partie visible (au-dessus de la
 * fiche d'explication quand celle-ci est en bas de l'écran).
 */
export function spotlight(target: Box, viewport: { width: number; height: number }, reservedBottom = 0, margin = 8): Box | null {
  const top = Math.max(target.top - margin, margin);
  const left = Math.max(target.left - margin, margin);
  const bottom = Math.min(target.top + target.height + margin, viewport.height - reservedBottom - margin);
  const right = Math.min(target.left + target.width + margin, viewport.width - margin);
  if (bottom - top < 24 || right - left < 24) return null;
  return { top, left, width: right - left, height: bottom - top };
}

const key = (accountId: string) => `kalende.tour.${accountId}`;

type TourStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readTourDone(accountId: string, storage: TourStorage | null = browserStorage()) {
  try {
    return storage?.getItem(key(accountId)) === 'done';
  } catch {
    return false;
  }
}

export function saveTourDone(accountId: string, storage: TourStorage | null = browserStorage()) {
  try {
    storage?.setItem(key(accountId), 'done');
  } catch {
    // Stockage bloqué : la visite pourra revenir, sans autre gêne.
  }
}
