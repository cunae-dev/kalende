// Traduction de l'interface (#83), sans dépendance : un dictionnaire par langue et t().
// Les textes sont dans messages/<langue>.json, le format lu et écrit par Weblate. fr.json est la
// source : il fixe les clés. L'anglais est complet ; ailleurs, un texte absent passe par l'anglais.
// Langue : celle choisie sur cet appareil, sinon la première du navigateur que Kalende connaît,
// sinon l'anglais. Une fois connecté, celle du compte l'emporte (champ locale, !75).
import cs from './messages/cs.json' with { type: 'json' };
import da from './messages/da.json' with { type: 'json' };
import de from './messages/de.json' with { type: 'json' };
import en from './messages/en.json' with { type: 'json' };
import es from './messages/es.json' with { type: 'json' };
import fr from './messages/fr.json' with { type: 'json' };
import it from './messages/it.json' with { type: 'json' };
import nl from './messages/nl.json' with { type: 'json' };
import pl from './messages/pl.json' with { type: 'json' };
import pt from './messages/pt.json' with { type: 'json' };
import sv from './messages/sv.json' with { type: 'json' };
import { browserStorage } from '../storage.ts';

export type MessageKey = keyof typeof fr;

export const locales = ['fr', 'en', 'de', 'es', 'it', 'nl', 'pt', 'pl', 'sv', 'cs', 'da'] as const;
export type Locale = typeof locales[number];

/** Nom de chaque langue dans sa propre langue, pour le choix dans Paramètres. */
export const localeNames: Record<Locale, string> = {
  fr: 'Français',
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  it: 'Italiano',
  nl: 'Nederlands',
  pt: 'Português',
  pl: 'Polski',
  sv: 'Svenska',
  cs: 'Čeština',
  da: 'Dansk',
};

/** Locale Intl des dates et montants. Anglais britannique : jour/mois/année ; portugais du Portugal. */
const intlLocales: Record<Locale, string> = {
  fr: 'fr-FR',
  en: 'en-GB',
  de: 'de-DE',
  es: 'es-ES',
  it: 'it-IT',
  nl: 'nl-NL',
  pt: 'pt-PT',
  pl: 'pl-PL',
  sv: 'sv-SE',
  cs: 'cs-CZ',
  da: 'da-DK',
};

const dictionaries: Record<Locale, Partial<Record<MessageKey, string>>> = { fr, en, de, es, it, nl, pt, pl, sv, cs, da };
const storageKey = 'kalende.locale';

type LocaleStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Langues du navigateur ; hors navigateur (tests, rendu au build) : aucune, donc français. */
function browserLanguages(): readonly string[] {
  return typeof window === 'undefined' ? [] : globalThis.navigator?.languages ?? [];
}

export function isLocale(value: unknown): value is Locale {
  return locales.includes(value as Locale);
}

/** Langue de départ : choix gardé sur l'appareil, sinon langue du navigateur. */
export function detectLocale(
  storage: LocaleStorage | null = browserStorage(),
  languages: readonly string[] = browserLanguages(),
): Locale {
  try {
    const saved = storage?.getItem(storageKey);
    if (isLocale(saved)) return saved;
  } catch {
    // Stockage bloqué : on suit le navigateur.
  }
  const known = languages.map((language) => language.toLowerCase().split('-')[0]).find(isLocale);
  return known ?? (languages.length > 0 ? 'en' : 'fr');
}

let current: Locale = detectLocale();
applyDocumentLang(current);

function applyDocumentLang(lang: Locale) {
  if (globalThis.document?.documentElement) globalThis.document.documentElement.lang = lang;
}

export function locale(): Locale {
  return current;
}

export function intlLocale(lang: Locale = current): string {
  return intlLocales[lang];
}

/** Change la langue des textes lus ensuite et la garde sur l'appareil. */
export function setLocale(next: Locale, storage: LocaleStorage | null = browserStorage()) {
  current = next;
  applyDocumentLang(next);
  try {
    storage?.setItem(storageKey, next);
  } catch {
    // Stockage bloqué : la langue vaut jusqu'à la fermeture de la page.
  }
}

/**
 * Texte d'une clé dans la langue courante, avec ses valeurs : t('summary.limitField', { currency: 'EUR' }).
 * Une valeur absente laisse {nom} visible, pour qu'un oubli se voie à la relecture.
 */
export function t(key: MessageKey, values: Record<string, string | number> = {}, lang: Locale = current): string {
  // || : Weblate peut écrire une chaîne vide pour un texte pas encore traduit.
  const text = dictionaries[lang][key] || en[key] || fr[key];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => name in values ? String(values[name]) : whole);
}

/** Singulier ou pluriel selon count (règles Intl de la langue) ; {count} est rempli d'office. */
export function tp(one: MessageKey, other: MessageKey, count: number, values: Record<string, string | number> = {}) {
  const rule = new Intl.PluralRules(intlLocale()).select(count);
  return t(rule === 'one' ? one : other, { count, ...values });
}

/** Clé de dictionnaire connue ? Pour les codes venus de l'API (erreurs de champ). */
export function hasKey(key: string): key is MessageKey {
  return key in fr;
}
