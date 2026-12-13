// Calcul des échéances (docs/api/modele-de-donnees.md, « Règles de périodicité »).
// Dates civiles YYYY-MM-DD, sans fuseau : calcul en jours UTC, jamais en instant local.

export type CycleUnit = 'week' | 'month' | 'year';

export interface Schedule {
  cycleUnit: CycleUnit;
  cycleInterval: number;
  anchorDate: string;
}

export interface RevisionData {
  effectiveFrom: string;
  amountCents: number;
  schedule: Schedule | null;
}

export interface Occurrence {
  date: string;
  amountCents: number;
}

const DAY_MS = 86_400_000;

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y as number, m as number, d as number];
}

function format(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function civilUtc(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function toDays(date: string): number {
  const [y, m, d] = parts(date);
  return civilUtc(y, m - 1, d).getTime() / DAY_MS;
}

function fromDays(days: number): string {
  const date = new Date(days * DAY_MS);
  return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function daysInMonth(y: number, m: number): number {
  return civilUtc(y, m, 0).getUTCDate();
}

/** Ancre + `months` mois ; jour absent du mois visé → dernier jour du mois. */
export function addMonthsClamped(anchor: string, months: number): string {
  const [y, m, d] = parts(anchor);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return format(year, month, Math.min(d, daysInMonth(year, month)));
}

/**
 * Date au-delà de 9999-12-31 (année à 5 chiffres ou invalide). Les dates sont comparées comme du
 * texte : « 10000-01-01 » se classerait avant « 9999-12-31 » et les boucles ne s'arrêteraient
 * plus (#73). Une telle date est donc traitée comme postérieure à toute borne.
 */
const beyondMax = (date: string) => date.length !== 10;

/** Échéance n (n ≥ 0), toujours calculée depuis l'ancre. */
export function nthDate(schedule: Schedule, n: number): string {
  const { cycleUnit, cycleInterval, anchorDate } = schedule;
  if (cycleUnit === 'week') return fromDays(toDays(anchorDate) + n * 7 * cycleInterval);
  const months = cycleUnit === 'month' ? n * cycleInterval : n * cycleInterval * 12;
  return addMonthsClamped(anchorDate, months);
}

/** Plus petit n tel que l'échéance n tombe le `start` ou après. */
function firstIndexFrom(schedule: Schedule, start: string): number {
  const { cycleUnit, cycleInterval, anchorDate } = schedule;
  if (start <= anchorDate) return 0;
  let n: number;
  if (cycleUnit === 'week') {
    n = Math.floor((toDays(start) - toDays(anchorDate)) / (7 * cycleInterval));
  } else {
    const [ay, am] = parts(anchorDate);
    const [sy, sm] = parts(start);
    const monthsApart = (sy - ay) * 12 + (sm - am);
    const step = cycleUnit === 'month' ? cycleInterval : cycleInterval * 12;
    n = Math.max(0, Math.floor(monthsApart / step) - 1);
  }
  for (;;) {
    const date = nthDate(schedule, n);
    if (beyondMax(date) || date >= start) return n;
    n += 1;
  }
}

function sortRevisions(revisions: RevisionData[]): RevisionData[] {
  return [...revisions].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1));
}

/** Montant en vigueur à une date : dernière révision avec effectiveFrom ≤ date. */
function amountAt(sorted: RevisionData[], date: string): number {
  let amount = sorted[0]?.amountCents ?? 0;
  for (const revision of sorted) {
    if (revision.effectiveFrom > date) break;
    amount = revision.amountCents;
  }
  return amount;
}

/**
 * Échéances entre `from` et `to` (inclus), triées. Une périodicité vaut de sa révision (incluse)
 * à la révision suivante qui en porte une (exclue). Rien après `endDate` (incluse).
 */
export function occurrencesBetween(
  revisions: RevisionData[],
  endDate: string | null,
  from: string,
  to: string,
  limit = Infinity,
): Occurrence[] {
  const sorted = sortRevisions(revisions);
  const segments = sorted.filter((revision) => revision.schedule !== null);
  const last = endDate !== null && endDate < to ? endDate : to;
  const result: Occurrence[] = [];
  for (let i = 0; i < segments.length && result.length < limit; i += 1) {
    const segment = segments[i] as RevisionData;
    const schedule = segment.schedule as Schedule;
    const segmentEnd = segments[i + 1]?.effectiveFrom; // exclue
    const start = from > segment.effectiveFrom ? from : segment.effectiveFrom;
    for (let n = firstIndexFrom(schedule, start); result.length < limit; n += 1) {
      const date = nthDate(schedule, n);
      if (beyondMax(date) || date > last || (segmentEnd !== undefined && date >= segmentEnd)) break;
      result.push({ date, amountCents: amountAt(sorted, date) });
    }
  }
  return result;
}

/** Prochaine échéance à partir d'aujourd'hui (inclus), ou null. */
export function nextOccurrence(
  revisions: RevisionData[],
  endDate: string | null,
  today: string,
): Occurrence | null {
  return occurrencesBetween(revisions, endDate, today, '9999-12-31', 1)[0] ?? null;
}

/** Périodicité en vigueur aujourd'hui ; la première si elle est à venir. */
export function currentSchedule(revisions: RevisionData[], today: string): Schedule {
  const segments = sortRevisions(revisions).filter((revision) => revision.schedule !== null);
  let current = segments[0];
  for (const segment of segments) {
    if (segment.effectiveFrom > today) break;
    current = segment;
  }
  if (!current?.schedule) throw new Error('révisions sans périodicité');
  return current.schedule;
}

/** Date du jour dans un fuseau IANA. */
export function todayIn(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Dernier jour d'un mois YYYY-MM. */
export function monthBounds(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return [format(y, m, 1), format(y, m, daysInMonth(y, m))];
}
