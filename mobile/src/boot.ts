// Démarrage de l'app mobile, chargé avant tout le reste (index.ts).
// 1. Le code commun du web (web/src/lib/target.ts) lit __KALENDE_MOBILE__ : l'API appelle alors
//    le serveur choisi au lieu de la même origine.
// 2. Le code commun garde ses réglages (serveur, thème, couleur, langue, affichage) dans
//    localStorage. React Native n'en a pas : on en fournit un, en mémoire, recopié dans le
//    stockage sécurisé du système pour survivre à la fermeture de l'app.
import * as SecureStore from 'expo-secure-store';

(globalThis as { __KALENDE_MOBILE__?: boolean }).__KALENDE_MOBILE__ = true;

// 3. Compléments pour le moteur JavaScript d'Android : voir polyfills.ts.
import './polyfills';

/** Clés fixes que le code commun lit. SecureStore ne sait pas lister ses entrées : les autres
 * clés écrites (ex. kalende.onboarding.<compte>) sont notées dans un index, relu au démarrage. */
const knownKeys = [
  'kalende.server',
  'kalende.theme',
  'kalende.color',
  'kalende.locale',
  'kalende.commitments-view',
];
const indexKey = 'kalende.keys';

const values = new Map<string, string>();
const extraKeys = new Set<string>();

/** SecureStore n'accepte que lettres, chiffres, « . », « - » et « _ » dans une clé. */
const storable = (key: string) => /^[\w.-]+$/.test(key);

function saveIndex() {
  void SecureStore.setItemAsync(indexKey, JSON.stringify([...extraKeys])).catch(() => undefined);
}

const storage: Storage = {
  get length() {
    return values.size;
  },
  key: (index) => [...values.keys()][index] ?? null,
  getItem: (key) => values.get(key) ?? null,
  setItem(key, value) {
    values.set(key, String(value));
    if (!storable(key)) return;
    void SecureStore.setItemAsync(key, String(value)).catch(() => undefined);
    if (!knownKeys.includes(key) && !extraKeys.has(key)) {
      extraKeys.add(key);
      saveIndex();
    }
  },
  removeItem(key) {
    values.delete(key);
    if (!storable(key)) return;
    void SecureStore.deleteItemAsync(key).catch(() => undefined);
    if (extraKeys.delete(key)) saveIndex();
  },
  clear() {
    for (const key of values.keys()) if (storable(key)) void SecureStore.deleteItemAsync(key).catch(() => undefined);
    values.clear();
    extraKeys.clear();
    saveIndex();
  },
};

// Sur un moteur qui a déjà localStorage (aperçu web), on garde le sien.
if (!('localStorage' in globalThis)) (globalThis as { localStorage?: Storage }).localStorage = storage;

async function read(key: string) {
  try {
    const value = await SecureStore.getItemAsync(key);
    if (value !== null) values.set(key, value);
  } catch {
    // Valeur illisible (clé du système changée) : le réglage par défaut s'applique.
  }
}

/** Lit les réglages gardés ; à attendre avant le premier rendu. */
export async function loadStorage() {
  try {
    const list: unknown = JSON.parse((await SecureStore.getItemAsync(indexKey)) ?? '[]');
    if (Array.isArray(list)) for (const key of list) if (typeof key === 'string' && storable(key)) extraKeys.add(key);
  } catch {
    // Index illisible : seules les clés fixes reviennent.
  }
  await Promise.all([...knownKeys, ...extraKeys].map(read));
}
