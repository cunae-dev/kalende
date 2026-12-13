// Présentation de la liste des abonnements (revue UX du 09/12) : tri selon la langue de
// l'interface, abonnements terminés à part, dernier prix connu et teinte de la pastille.
import { intlLocale } from './i18n/index.ts';

/** Tri alphabétique selon la langue : « Électricité » se range à E, pas après « Streaming ». */
export function sortByName<Entry extends { name: string }>(entries: readonly Entry[], locale = intlLocale()) {
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return entries.toSorted((a, b) => collator.compare(a.name, b.name));
}

/** En cours d'abord, terminés ensuite ; chaque groupe trié par nom. */
export function splitEnded<Entry extends { name: string; status: 'active' | 'ended' }>(entries: readonly Entry[], locale = intlLocale()) {
  const sorted = sortByName(entries, locale);
  return { current: sorted.filter((entry) => entry.status !== 'ended'), ended: sorted.filter((entry) => entry.status === 'ended') };
}

/** Prix à afficher : la prochaine échéance, sinon le dernier prix daté (abonnement terminé). */
export function shownAmount(entry: { nextOccurrence: { amountCents: number } | null; revisions: readonly { effectiveFrom: string; amountCents: number }[] }) {
  if (entry.nextOccurrence) return entry.nextOccurrence.amountCents;
  const last = entry.revisions.toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)).at(-1);
  return last?.amountCents ?? null;
}

export const TONES = 8;

/** Teinte stable d'une catégorie (0 à TONES - 1), tirée de son identifiant ; null sans catégorie. */
export function categoryTone(categoryId: string | null | undefined) {
  if (!categoryId) return null;
  let hash = 0;
  for (const char of categoryId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % TONES;
}
