// Langues du compte (#83). Le code pt désigne le portugais du Portugal.
export const LOCALES = ['fr', 'en', 'de', 'es', 'nl', 'pt', 'it', 'pl', 'sv', 'cs', 'da'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'fr';

/** Schéma : langue facultative d'un compte. */
export const LocaleSchema = { enum: [...LOCALES] } as const;

/** Langue utilisable : celle donnée si connue, sinon le français. */
export const localeOf = (value: string | null | undefined): Locale =>
  (LOCALES as readonly string[]).includes(value ?? '') ? (value as Locale) : DEFAULT_LOCALE;
