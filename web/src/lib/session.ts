import type { Session } from './api.ts';

const key = 'kalende.session';

export function readSession() {
  try {
    const item = sessionStorage.getItem(key);
    if (!item) return null;
    const session: Session = JSON.parse(item);
    return typeof session?.token === 'string' && Number.isFinite(Date.parse(session.expiresAt))
      ? session
      : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null) {
  try {
    if (session) sessionStorage.setItem(key, JSON.stringify(session));
    else sessionStorage.removeItem(key);
  } catch {
    // La session reste utilisable en mémoire si le navigateur bloque le stockage.
  }
}
