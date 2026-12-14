// Aides des sélecteurs (#49).
import { intlLocale } from './i18n/index.ts';

/** Texte de recherche sans casse ni accents : « électricité » trouve « Electricite ». */
export function normalizeSearch(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

/** Ordre alphabétique de la langue affichée : « Électricité » se range à E, pas après « Z ». */
export function sortByLabel<Option extends { label: string }>(options: readonly Option[]) {
  return options.toSorted((a, b) => a.label.localeCompare(b.label, intlLocale()));
}

/** Options filtrées par une recherche (#92) : sans casse ni accents, triées dans l'ordre de la langue. */
export function filterOptions<Option extends { label: string }>(options: readonly Option[], query: string) {
  const sorted = sortByLabel(options);
  const q = normalizeSearch(query);
  return q ? sorted.filter((option) => normalizeSearch(option.label).includes(q)) : sorted;
}

export type CycleUnit = 'week' | 'month' | 'year';
export type Frequency = 'month' | 'year' | 'week' | 'custom';

/** Fréquence affichée pour une périodicité : « tous les 1 mois » devient « Chaque mois ». */
export function frequencyOf(unit: CycleUnit, interval: number): Frequency {
  return interval === 1 ? unit : 'custom';
}
