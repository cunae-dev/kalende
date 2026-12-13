// Traduction de l'interface (#83), sans dépendance : un dictionnaire typé par langue et t().
// Langue : celle choisie sur cet appareil, sinon celle du navigateur (anglais si elle commence par
// « en », français sinon). Une fois connecté, celle du compte l'emporte (champ locale, !75).
import { en } from './en.ts';
import { fr, type MessageKey } from './fr.ts';
import { browserStorage } from '../storage.ts';

export type { MessageKey } from './fr.ts';

export const locales = ['fr', 'en'] as const;
export type Locale = typeof locales[number];

/** Nom de chaque langue dans sa propre langue, pour le choix dans Paramètres. */
export const localeNames: Record<Locale, string> = { fr: 'Français', en: 'English' };

const dictionaries: Record<Locale, Record<MessageKey, string>> = { fr, en };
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
  const first = languages.find((language) => /^(fr|en)\b/i.test(language)) ?? '';
  return first.toLowerCase().startsWith('en') ? 'en' : 'fr';
}

let current: Locale = detectLocale();
applyDocumentLang(current);

function applyDocumentLang(lang: Locale) {
  if (globalThis.document?.documentElement) globalThis.document.documentElement.lang = lang;
}

export function locale(): Locale {
  return current;
}

/** Locale Intl des dates et montants : français de France, anglais britannique (jour/mois/année). */
export function intlLocale(lang: Locale = current): string {
  return lang === 'en' ? 'en-GB' : 'fr-FR';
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
  const text = dictionaries[lang][key] ?? fr[key];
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
