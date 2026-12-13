// Bibliothèque d'icônes (#81) : dashboard-icons (Apache-2.0). La liste des noms est figée dans
// l'image (assets/icon-library.json, sans auteurs ni adresses) : une recherche ne sort jamais du
// serveur. Seule l'icône choisie est téléchargée, depuis une adresse fixe épinglée sur un commit.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readBoundedBody, ResponseTooLarge } from './http-body.ts';
import { detectIconType } from './icons.ts';

interface LibraryFile {
  source: string;
  license: string;
  commit: string;
  icons: [string, string[]][];
}

const library = JSON.parse(readFileSync(new URL('../assets/icon-library.json', import.meta.url), 'utf8')) as LibraryFile;
const names = new Set(library.icons.map(([name]) => name));
const TIMEOUT_MS = 10_000;
const MAX_RESULTS = 24;

export const ICON_LIBRARY_COMMIT = library.commit;
export const DEFAULT_ICON_LIBRARY_URL = `https://raw.githubusercontent.com/homarr-labs/dashboard-icons/${library.commit}/png/`;

/**
 * Lit KALENDE_ICON_LIBRARY : vide = dashboard-icons sur GitHub, au commit de la liste ; `off` =
 * désactivée ; sinon l'adresse d'un miroir au même format (`<adresse><nom>.png`), finie par « / ».
 */
export function parseIconLibraryUrl(value: string | undefined): string | null {
  const raw = (value ?? '').trim();
  if (raw === '') return DEFAULT_ICON_LIBRARY_URL;
  if (raw === 'off') return null;
  let url: URL | null;
  try {
    url = new URL(raw);
  } catch {
    url = null;
  }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.search || !url.pathname.endsWith('/')) {
    throw new Error(`KALENDE_ICON_LIBRARY=${raw} refusé : off, ou l'adresse http(s) d'un miroir finie par « / ».`);
  }
  return url.href;
}

/** Saisie ramenée à la forme des noms : minuscules, sans accents, tirets. */
export function normalizeQuery(query: string): string {
  return query
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[\s_+.]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

const compact = (value: string) => value.replace(/-/g, '');

/** Recherche dans les noms et les alias : nom exact, puis début, puis contenu ; 24 résultats au plus. */
export function searchIcons(query: string): string[] {
  const q = normalizeQuery(query);
  if (q.length === 0) return [];
  const flat = compact(q);
  const scored: [number, string][] = [];
  for (const [name, aliases] of library.icons) {
    const keys = [name, ...aliases.map(normalizeQuery)];
    let score = Infinity;
    for (const key of keys) {
      if (key === q || compact(key) === flat) score = Math.min(score, 0);
      else if (key.startsWith(q) || compact(key).startsWith(flat)) score = Math.min(score, 1);
      else if (key.includes(q) || compact(key).includes(flat)) score = Math.min(score, 2);
    }
    if (score !== Infinity) scored.push([score, name]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1], 'en'))
    .slice(0, MAX_RESULTS)
    .map(([, name]) => name);
}

export const isLibraryIcon = (name: string) => names.has(name);

export class IconLibraryError extends Error {
  readonly reason: 'too_large' | 'unavailable';
  constructor(reason: 'too_large' | 'unavailable') {
    super(reason);
    this.reason = reason;
  }
}

/**
 * Télécharge `<base><nom>.png` : nom pris dans la liste figée (jamais une adresse saisie), sans
 * redirection, 10 s, taille plafonnée pendant la lecture.
 */
export async function downloadIcon(base: string, name: string, maxBytes: number, fetcher: typeof fetch = fetch): Promise<Buffer> {
  if (!isLibraryIcon(name)) throw new IconLibraryError('unavailable');
  let response: Response;
  try {
    response = await fetcher(new URL(`${name}.png`, base).href, {
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'image/png' },
    });
  } catch {
    throw new IconLibraryError('unavailable');
  }
  if (!response.ok || !response.body) throw new IconLibraryError('unavailable');
  try {
    return await readBoundedBody(response, maxBytes);
  } catch (error) {
    throw new IconLibraryError(error instanceof ResponseTooLarge ? 'too_large' : 'unavailable');
  }
}

/** Aperçu prêt à servir : image vérifiée, type détecté et empreinte pour l'ETag. */
export interface IconPreview {
  data: Buffer;
  contentType: 'image/png' | 'image/webp';
  etag: string;
}

// Cache d'aperçus côté serveur : les images d'un commit ne changent pas. Borné en octets et en
// nombre, il évite de retélécharger les mêmes icônes à chaque recherche.
const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
const PREVIEW_MAX_BYTES = 8 * 1024 * 1024;
const PREVIEW_MAX_ENTRIES = 256;

export class IconPreviewCache {
  readonly #ttlMs: number;
  readonly #maxBytes: number;
  readonly #maxEntries: number;
  readonly #now: () => number;
  readonly #entries = new Map<string, { preview: IconPreview; storedAt: number }>();
  #bytes = 0;

  constructor(
    options: { ttlMs?: number; maxBytes?: number; maxEntries?: number; now?: () => number } = {},
  ) {
    this.#ttlMs = options.ttlMs ?? PREVIEW_TTL_MS;
    this.#maxBytes = options.maxBytes ?? PREVIEW_MAX_BYTES;
    this.#maxEntries = options.maxEntries ?? PREVIEW_MAX_ENTRIES;
    this.#now = options.now ?? Date.now;
  }

  get(name: string): IconPreview | null {
    const found = this.#entries.get(name);
    if (!found) return null;
    if (this.#now() - found.storedAt >= this.#ttlMs) {
      this.#delete(name);
      return null;
    }
    return found.preview;
  }

  set(name: string, preview: IconPreview): void {
    this.#delete(name);
    // Une image plus grosse que le cache entier n'y entre pas : elle est servie sans être gardée.
    if (preview.data.length > this.#maxBytes) return;
    while (this.#entries.size >= this.#maxEntries || this.#bytes + preview.data.length > this.#maxBytes) {
      const oldest = this.#entries.keys().next().value;
      if (oldest === undefined) break;
      this.#delete(oldest);
    }
    this.#entries.set(name, { preview, storedAt: this.#now() });
    this.#bytes += preview.data.length;
  }

  #delete(name: string): void {
    const found = this.#entries.get(name);
    if (!found) return;
    this.#entries.delete(name);
    this.#bytes -= found.preview.data.length;
  }

  /** Pour les tests : nombre d'images gardées. */
  get size(): number {
    return this.#entries.size;
  }
}

/**
 * Aperçus de la bibliothèque (#93) : nom pris dans la liste figée seulement, téléchargement par
 * downloadIcon (adresse fixe, sans redirection, taille plafonnée), cache et appels simultanés
 * regroupés pour ne télécharger qu'une fois la même icône.
 */
export class IconPreviews {
  readonly #base: string;
  readonly #maxBytes: number;
  readonly #fetcher: typeof fetch;
  readonly #cache: IconPreviewCache;
  readonly #inFlight = new Map<string, Promise<IconPreview>>();

  constructor(options: { base: string; maxBytes: number; fetcher?: typeof fetch; cache?: IconPreviewCache }) {
    this.#base = options.base;
    this.#maxBytes = options.maxBytes;
    this.#fetcher = options.fetcher ?? fetch;
    this.#cache = options.cache ?? new IconPreviewCache();
  }

  async get(name: string): Promise<IconPreview> {
    if (!isLibraryIcon(name)) throw new IconLibraryError('unavailable');
    const cached = this.#cache.get(name);
    if (cached) return cached;
    const pending = this.#inFlight.get(name);
    if (pending) return pending;
    const request = (async () => {
      const data = await downloadIcon(this.#base, name, this.#maxBytes, this.#fetcher);
      const detected = detectIconType(data);
      if (detected !== 'image/png' && detected !== 'image/webp') throw new IconLibraryError('unavailable');
      const preview: IconPreview = {
        data,
        contentType: detected,
        etag: `"${createHash('sha256').update(data).digest('hex')}"`,
      };
      this.#cache.set(name, preview);
      return preview;
    })();
    const tracked = request.finally(() => this.#inFlight.delete(name));
    this.#inFlight.set(name, tracked);
    return tracked;
  }
}

