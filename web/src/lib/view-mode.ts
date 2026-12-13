// Affichage des abonnements (#95) : liste ou grille. Gardé dans ce navigateur, pas sur le compte.
import { browserStorage } from './storage.ts';
export const viewModes = ['list', 'grid'] as const;
export type ViewMode = typeof viewModes[number];

const key = 'kalende.commitments-view';

type ViewStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readViewMode(storage: ViewStorage | null = browserStorage()): ViewMode {
  try {
    const value = storage?.getItem(key);
    return viewModes.includes(value as ViewMode) ? value as ViewMode : 'list';
  } catch {
    return 'list';
  }
}

export function saveViewMode(mode: ViewMode, storage: ViewStorage | null = browserStorage()) {
  try {
    if (mode === 'list') storage?.setItem(key, 'list');
    else storage?.setItem(key, 'grid');
  } catch {
    // Stockage bloqué : le choix vaut jusqu'à la fermeture de la page.
  }
}

/** L'autre mode : le bouton bascule de l'un à l'autre. */
export function toggleView(mode: ViewMode): ViewMode {
  return mode === 'list' ? 'grid' : 'list';
}
