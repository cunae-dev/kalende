// Adresse du serveur Kalende pour l'app mobile (#44). Ce n'est pas un secret : elle reste
// dans localStorage, qui survit à la fermeture de l'app, contrairement à la session.
import { mobileApp } from './target.ts';
import { browserStorage } from './storage.ts';

export const defaultServer = 'https://app.kalende.fr';

const key = 'kalende.server';

type ServerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Ramène une saisie à l'origine HTTPS du serveur, ou null si elle n'en est pas une. */
export function normalizeServer(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '/api' && url.pathname !== '/api/') return null;
  return url.origin;
}

export function readServer(storage: ServerStorage | null = browserStorage()): string {
  try {
    return normalizeServer(storage?.getItem(key) ?? '') ?? '';
  } catch {
    return '';
  }
}

export function saveServer(origin: string, storage: ServerStorage | null = browserStorage()) {
  try {
    storage?.setItem(key, origin);
  } catch {
    // Stockage bloqué : l'adresse sera redemandée au prochain lancement.
  }
}

/** Préfixe des appels d'API : vide sur le web (même origine), le serveur choisi dans l'app. */
export function apiBase() {
  return mobileApp ? readServer() : '';
}

export type ServerCheck = 'ok' | 'not_kalende' | 'unreachable';

/** Vérifie qu'une adresse répond comme un serveur Kalende (GET /api/v1/meta). */
export async function checkServer(origin: string, fetcher: typeof fetch = fetch): Promise<ServerCheck> {
  let response: Response;
  try {
    response = await fetcher(`${origin}/api/v1/meta`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    return 'unreachable';
  }
  if (!response.ok) return 'not_kalende';
  const meta = await response.json().catch(() => null);
  return meta?.name === 'kalende' ? 'ok' : 'not_kalende';
}
