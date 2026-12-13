import type { Schedule } from './api.ts';
import { intlLocale, locale, t, tp } from './i18n/index.ts';

export function parseCents(input: string) {
  const text = input.trim();
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(text)) return null;

  const [whole, fraction = ''] = text.split(/[,.]/);
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return cents <= 1_000_000_000_000 ? cents : null;
}

export function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat(intlLocale(), { style: 'currency', currency }).format(cents / 100);
}

/** Montant converti au dernier taux connu (#82) : « ≈ » devant. */
export function approxMoney(cents: number, currency: string, approximate: boolean) {
  return `${approximate ? '≈ ' : ''}${formatMoney(cents, currency)}`;
}

/** Montant à modifier dans un champ : virgule en français, point en anglais ; parseCents lit les deux. */
export function inputMoney(cents: number | null) {
  if (cents === null) return '';
  const text = (cents / 100).toFixed(2);
  return locale() === 'fr' ? text.replace('.', ',') : text;
}

export function householdDate(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function dateLabel(date: string, options?: Intl.DateTimeFormatOptions) {
  const formatOptions = options ?? { dateStyle: 'medium' };
  return new Intl.DateTimeFormat(intlLocale(), { ...formatOptions, timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function scheduleLabel({ cycleUnit, cycleInterval }: Schedule) {
  if (cycleInterval === 1) return t(`schedule.every.${cycleUnit}`);
  return tp(`schedule.many.${cycleUnit}.one`, `schedule.many.${cycleUnit}.other`, cycleInterval);
}

/** Graduation d'axe (revue UX du 09/12) : « 6 k€ » plutôt que « 6 000,00 € ». */
export function axisMoney(cents: number, currency: string) {
  return new Intl.NumberFormat(intlLocale(), {
    style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1,
  }).format(cents / 100);
}
