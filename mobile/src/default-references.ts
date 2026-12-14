// Listes de références par défaut (alignées sur api/src/defaults.ts) pour l'accueil Android.
import { additionalDefaults } from './additional-defaults.ts';
import { normalizeSearch, type Locale, type ReferenceKind } from './shared.ts';

type Defaults = Record<ReferenceKind, readonly string[]>;

/** Une langue sans liste ici reçoit les noms anglais. */
const DEFAULTS: Partial<Record<Locale, Defaults>> & { en: Defaults } = {
  fr: {
    categories: [
      'Sport', 'Divertissement', 'Électricité', 'Loyer', 'Cosmétique', 'Internet',
      'Mobile', 'Gaz', 'Eau', 'Assurance', 'Transport', 'Streaming', 'Logiciels',
    ],
    'income-types': [
      'Salaire', 'Prime', 'Allocations', 'Retraite', 'Indemnités chômage', 'Loyer perçu',
    ],
    'payment-methods': [
      'Carte bancaire', 'Prélèvement SEPA', 'Virement SEPA', 'PayPal', 'Alma', 'Klarna',
    ],
  },
  en: {
    categories: [
      'Sport', 'Entertainment', 'Electricity', 'Rent', 'Beauty', 'Internet',
      'Mobile', 'Gas', 'Water', 'Insurance', 'Transport', 'Streaming', 'Software',
    ],
    'income-types': [
      'Salary', 'Bonus', 'Benefits', 'Pension', 'Unemployment benefits', 'Rental income',
    ],
    'payment-methods': [
      'Bank card', 'Direct debit', 'Bank transfer', 'PayPal', 'Alma', 'Klarna',
    ],
  },
  ...additionalDefaults,
};

export function defaultReferences(kind: ReferenceKind, lang: Locale): readonly string[] {
  return (DEFAULTS[lang] ?? DEFAULTS.en)[kind];
}

/** Retourne les noms par défaut pas encore présents dans le foyer (sans casse ni accents). */
export function missingDefaultReferences(
  existing: readonly { name: string }[],
  defaults: readonly string[],
): string[] {
  const present = new Set(existing.map((item) => normalizeSearch(item.name)));
  return defaults.filter((name) => !present.has(normalizeSearch(name)));
}
