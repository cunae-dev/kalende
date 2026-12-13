// Règles de la page /rejoindre (#139), hors composant pour être testées.
import { ApiError, type JoinPreview } from './api.ts';

/** Panne passagère (réseau, serveur, trop d'essais) : le même lien peut être réessayé. */
export function retryable(cause: unknown) {
  return !(cause instanceof ApiError) || cause.status >= 500 || cause.status === 408 || cause.status === 429;
}

export function canConfirm(preview: JoinPreview | undefined, confirmedDeletion: boolean) {
  if (!preview || preview.outcome === 'last_admin') return false;
  return preview.outcome !== 'delete_household' || confirmedDeletion;
}

/** Confirmation partie sans réponse claire : elle a pu aboutir. Une limite d'essais, elle, n'a rien fait. */
export function unknownOutcome(cause: unknown) {
  return retryable(cause) && !(cause instanceof ApiError && cause.status === 429);
}

/**
 * Lien refusé après une confirmation sans réponse : il a pu servir, ou expirer. L'API ne donne aucune
 * preuve (le nom d'un espace n'est pas unique et peut changer) : la page n'affirme rien.
 */
export function maybeJoined(unanswered: boolean, cause: unknown) {
  return unanswered && cause instanceof ApiError && cause.code === 'invalid_token';
}
