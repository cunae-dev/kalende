// Logique pure de session mobile (#137, M1) : lecture/suppression dans le stockage sécurisé,
// expiration au-delà du plafond 32 bits de setTimeout (24,85 j) et déconnexion résiliente hors ligne.
import type { Session } from './shared.ts';

export const SESSION_KEY = 'kalende.session';
export const MAX_TIMEOUT_MS = 2_147_483_647;

export interface SessionStorageAdapter {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export async function readSessionFrom(store: SessionStorageAdapter): Promise<Session | null> {
  try {
    const item = await store.getItemAsync(SESSION_KEY);
    if (!item) return null;
    const session = JSON.parse(item) as Session;
    return typeof session?.token === 'string' && Number.isFinite(Date.parse(session.expiresAt)) ? session : null;
  } catch {
    return null;
  }
}

/**
 * Enregistre ou supprime la session dans le stockage sécurisé.
 * À la déconnexion (session === null), si la suppression est refusée, le jeton est écrasé par une
 * valeur vide, que readSessionFrom ignore. Si l'écrasement échoue aussi, l'erreur est propagée.
 */
export async function saveSessionTo(store: SessionStorageAdapter, session: Session | null): Promise<void> {
  if (session === null) {
    try {
      await store.deleteItemAsync(SESSION_KEY);
    } catch (cause) {
      await store.setItemAsync(SESSION_KEY, '').catch(() => { throw cause; });
    }
    return;
  }
  try {
    await store.setItemAsync(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Stockage indisponible : la session reste valable tant que l'app est ouverte.
  }
}

export interface ExpiryTimerDeps {
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

/**
 * Planifie le rappel d'expiration d'une session, y compris au-delà de 24,85 jours (30 jours côté API).
 * Retourne une fonction d'annulation.
 */
export function scheduleSessionExpiry(
  expiresAt: string,
  onExpire: () => void,
  deps: ExpiryTimerDeps = {},
): () => void {
  const deadline = Date.parse(expiresAt);
  if (!Number.isFinite(deadline)) return () => undefined;

  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? setTimeout;
  const clearTimer = deps.clearTimer ?? clearTimeout;

  let handle: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;

  const arm = () => {
    if (cancelled) return;
    const remaining = deadline - now();
    if (remaining <= 0) {
      handle = undefined;
      onExpire();
      return;
    }
    if (remaining > MAX_TIMEOUT_MS) {
      handle = setTimer(arm, MAX_TIMEOUT_MS);
    } else {
      handle = setTimer(() => {
        if (cancelled) return;
        handle = undefined;
        if (deadline - now() > 0) arm();
        else onExpire();
      }, remaining);
    }
  };

  const initial = deadline - now();
  if (initial <= 0) {
    handle = setTimer(() => {
      if (cancelled) return;
      handle = undefined;
      onExpire();
    }, 0);
  } else {
    arm();
  }

  return () => {
    cancelled = true;
    if (handle !== undefined) {
      clearTimer(handle);
      handle = undefined;
    }
  };
}

/**
 * Ferme la session sur l'appareil (#142) : efface le jeton et les rappels. Les deux sont toujours
 * tentés ; un échec est propagé pour que l'app n'annonce pas une déconnexion incomplète.
 */
export async function closeLocalSession(
  clearSession: () => Promise<void>,
  clearReminders: () => Promise<void>,
): Promise<void> {
  const results = await Promise.allSettled([clearSession(), clearReminders()]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

/**
 * Déconnecte l'appareil sans attendre le serveur : réseau suspendu, hors ligne ou erreur 5xx ne
 * retardent pas l'effacement local. La révocation du jeton est demandée en parallèle.
 */
export async function performLogout(
  logoutApi: () => Promise<unknown>,
  clearLocal: () => Promise<void>,
): Promise<void> {
  void logoutApi().catch(() => undefined);
  await clearLocal();
}
