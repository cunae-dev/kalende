// Détection d'un fournisseur connu dans le nom saisi (#51), sans appel externe.
// Le nom et les variantes sont ramenés à des mots : sans casse, accents ni ponctuation, « + » lu
// « plus ». Une variante est reconnue sur des mots entiers, même collés ou séparés autrement
// (« Chat GPT », « disneyplus », « PAYPAL *NETFLIX.COM »). La plus longue l'emporte (« free mobile »
// avant « free »). Sans variante exacte, une faute de frappe est tolérée sur les variantes d'au
// moins 7 lettres (« Netflx », « Spotfy ») : une lettre en trop, en moins, changée ou inversée.
import { normalizeSearch } from '../choice.ts';
import { providers, type Provider } from './catalog.ts';

export interface Match {
  provider: Provider;
  /** Catégorie proposée, qui peut dépendre de la variante reconnue. */
  category: string;
}

/** Mots d'un texte : « Disney+ » → ['disney', 'plus'], « L'Équipe » → ['l', 'equipe']. */
export function providerWords(text: string): string[] {
  return normalizeSearch(text).replace(/\+/g, ' plus ').split(/[^a-z0-9]+/).filter(Boolean);
}

/** Variantes prêtes à comparer : mots collés, catégorie proposée, nombre de mots. */
interface Variant {
  key: string;
  words: number;
  provider: Provider;
  category: string;
}

const MAX_WORDS = 4;
const FUZZY_MIN = 7;
/** Mots courants à une lettre d'une variante : jamais lus comme une faute (« copilote » ≠ Copilot). */
const REAL_WORDS = new Set(['copilote', 'telegramme']);

const variants: Variant[] = providers.flatMap((provider) => provider.aliases.map((alias) => {
  const [text, category] = typeof alias === 'string' ? [alias, provider.category] : alias;
  const words = providerWords(text);
  return { key: words.join(''), words: words.length, provider, category };
}));
const byKey = new Map<string, Variant>();
for (const variant of variants) if (!byKey.has(variant.key)) byKey.set(variant.key, variant);

/** Une seule faute entre a et b : lettre ajoutée, retirée, remplacée, ou deux voisines inversées. */
export function oneTypo(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1)
      || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/**
 * Morceaux du nom à comparer : chaque suite de 1 à 4 mots, collés. Un morceau de plusieurs mots
 * doit faire au moins 4 lettres (« s fr » ne vaut pas « sfr »).
 */
function pieces(words: string[]) {
  const out: { key: string; words: number }[] = [];
  for (let start = 0; start < words.length; start++) {
    let key = '';
    for (let count = 1; count <= MAX_WORDS && start + count <= words.length; count++) {
      key += words[start + count - 1];
      if (count === 1 || key.length >= 4) out.push({ key, words: count });
    }
  }
  return out;
}

const pick = (variant: Variant): Match => ({ provider: variant.provider, category: variant.category });

export function detectProvider(name: string): Match | null {
  const found = pieces(providerWords(name));
  if (found.length === 0) return null;
  let best: Variant | null = null;
  for (const piece of found) {
    const variant = byKey.get(piece.key);
    if (variant && variant.key.length > (best?.key.length ?? 0)) best = variant;
  }
  if (best) return pick(best);
  // Faute de frappe : seulement sur un morceau du même nombre de mots, pour ne pas coller deux mots
  // voisins par hasard. La plus longue variante l'emporte, puis l'ordre du catalogue.
  for (const variant of variants) {
    if (variant.key.length < FUZZY_MIN || variant.key.length <= (best?.key.length ?? 0)) continue;
    if (found.some((piece) => piece.words === variant.words && !REAL_WORDS.has(piece.key) && oneTypo(piece.key, variant.key))) best = variant;
  }
  return best && pick(best);
}

/** Catégories par défaut en anglais (api/src/defaults.ts) : un foyer anglais reçoit aussi la sienne. */
const englishCategory: Record<string, string> = {
  divertissement: 'entertainment',
  electricite: 'electricity',
  eau: 'water',
  gaz: 'gas',
  assurance: 'insurance',
  logiciels: 'software',
  presse: 'news',
  alimentation: 'food',
};

/** Identifiant de la catégorie du foyer portant le nom proposé, ou '' si elle n'existe pas. */
export function suggestedCategoryId(match: Match | null, categories: { id: string; name: string }[]) {
  if (!match) return '';
  const wanted = normalizeSearch(match.category);
  const names = [wanted, englishCategory[wanted]].filter(Boolean);
  for (const name of names) {
    const found = categories.find((category) => normalizeSearch(category.name) === name);
    if (found) return found.id;
  }
  return '';
}

/**
 * Catégorie à présélectionner après la saisie du nom. Un choix fait par la personne (y compris
 * « Aucune ») ou déjà enregistré n'est jamais remplacé.
 */
export function categoryAfterSuggestion(current: string, chosen: boolean, suggested: string) {
  return chosen ? current : suggested;
}

/** Initiale de la pastille quand aucun logo libre n'existe. */
export function initialOf(name: string) {
  return [...name.trim()][0]?.toLocaleUpperCase('fr') ?? '?';
}
