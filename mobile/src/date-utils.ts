// Outils de date pour les formulaires mobiles (#118) : validation ISO et en-têtes de semaine
// calculés dynamiquement selon la langue active.
import { dateLabel } from './shared.ts';

/** Date AAAA-MM-JJ valide ? */
export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Date du jour en heure locale de l'appareil (AAAA-MM-JJ), jamais UTC. */
export function localTodayIso(now = new Date()): string {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Initiales des jours de la semaine (lundi à dimanche) dans la langue courante. */
export function weekdayHeaders(): string[] {
  return Array.from({ length: 7 }, (_, index) => dateLabel(`2024-01-0${index + 1}`, { weekday: 'narrow' }));
}
