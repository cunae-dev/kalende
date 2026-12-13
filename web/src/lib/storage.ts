// Stockage du navigateur (#137) : un seul accès protégé pour le thème, la langue, la session, etc.
// Stockage bloqué (cookies refusés, navigation privée stricte) ou absent (app React Native, tests) :
// null, et chaque module garde sa valeur par défaut.

export type StorageKind = 'local' | 'session';

export function browserStorage(kind: StorageKind = 'local'): Storage | null {
  try {
    return (kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage) ?? null;
  } catch {
    return null;
  }
}
