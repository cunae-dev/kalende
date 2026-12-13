// Suggestions refusées (#51). L'API n'a pas de champ pour cela : le refus est retenu sur cet
// appareil, par abonnement et pour le nom refusé (renommer réactive la détection).
import { normalizeSearch } from '../choice.ts';
import { browserStorage } from '../storage.ts';

const key = 'kalende.fournisseurs-refuses';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readRefusals(store: Store | null = browserStorage()): Record<string, string> {
  try {
    const value: unknown = JSON.parse(store?.getItem(key) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, string> : {};
  } catch {
    return {};
  }
}

export function isRefused(refusals: Record<string, string>, id: string, name: string) {
  return refusals[id] === normalizeSearch(name);
}

/** Enregistre ou lève le refus d'un abonnement et renvoie la table à jour. */
export function saveRefusal(
  id: string, name: string, refused: boolean, store: Store | null = browserStorage(),
): Record<string, string> {
  const refusals = readRefusals(store);
  if (refused) refusals[id] = normalizeSearch(name);
  else delete refusals[id];
  try {
    store?.setItem(key, JSON.stringify(refusals));
  } catch {
    // Stockage bloqué : le refus vaut jusqu'au rechargement.
  }
  return refusals;
}
