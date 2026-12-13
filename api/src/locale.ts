// Langues (#83) : français par défaut, anglais. Ajouter une langue : ce tableau, api/mails/<code>/
// et les listes préremplies (defaults.ts) ; un modèle de mail absent retombe sur le français.
export const LOCALES = ['fr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'fr';

/** Schéma : langue facultative d'un compte. */
export const LocaleSchema = { enum: [...LOCALES] } as const;

/** Langue utilisable : celle donnée si connue, sinon le français. */
export const localeOf = (value: string | null | undefined): Locale =>
  (LOCALES as readonly string[]).includes(value ?? '') ? (value as Locale) : DEFAULT_LOCALE;
