// Planification pure des rappels locaux (Android & iOS), sans dépendance Expo :
// 1. Un résumé quotidien à 09:00 heure locale avant les prochaines dépenses.
// 2. Un rappel mensuel à 09:00 en début de mois (le 1er) ou le jour choisi (1 à 31).
import type { Locale, Occurrence } from './shared.ts';
import { mFor } from './texts.ts';

export const reminderDays = [1, 3, 7] as const;
export type ReminderDays = (typeof reminderDays)[number];

export const monthlyPresetDays = [1, 5, 10, 15, 25] as const;

export interface LocalNotificationPrefs {
  enabled: boolean;
  daysBefore: ReminderDays;
  monthlyEnabled: boolean;
  /** Jour du mois (1 à 31, 1 par défaut) ; ramené au dernier jour pour les mois plus courts. */
  monthlyDay: number;
}

export interface PlannedNotification {
  key: string;
  triggerAt: Date;
  dueDate: string;
  title: string;
  body: string;
}

export const defaultLocalNotificationPrefs: LocalNotificationPrefs = {
  enabled: false,
  daysBefore: 3,
  monthlyEnabled: false,
  monthlyDay: 1,
};

const MAX_SCHEDULED = 24;
const MONTHLY_SCHEDULE_COUNT = 6;
const REMINDER_HOUR = 9;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function localNotificationPrefsKey(userId: string): string {
  const safe = userId.replace(/[^\w.-]/g, '_') || 'default';
  return `kalende.local-notif.${safe}`;
}

export function isReminderDays(value: unknown): value is ReminderDays {
  return value === 1 || value === 3 || value === 7;
}

export function clampMonthlyDay(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return defaultLocalNotificationPrefs.monthlyDay;
  return Math.max(1, Math.min(31, Math.trunc(value)));
}

export function anyLocalNotificationEnabled(prefs: LocalNotificationPrefs): boolean {
  return prefs.enabled || prefs.monthlyEnabled;
}

export function readLocalNotificationPrefs(userId: string): LocalNotificationPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(localNotificationPrefsKey(userId));
    if (!raw) return { ...defaultLocalNotificationPrefs };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...defaultLocalNotificationPrefs };
    const record = parsed as Record<string, unknown>;
    return {
      enabled: record.enabled === true,
      daysBefore: isReminderDays(record.daysBefore) ? record.daysBefore : defaultLocalNotificationPrefs.daysBefore,
      monthlyEnabled: record.monthlyEnabled === true,
      monthlyDay: clampMonthlyDay(record.monthlyDay),
    };
  } catch {
    return { ...defaultLocalNotificationPrefs };
  }
}

export function saveLocalNotificationPrefs(userId: string, prefs: LocalNotificationPrefs): void {
  try {
    globalThis.localStorage?.setItem(localNotificationPrefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Stockage indisponible : la préférence reste en mémoire pendant la session.
  }
}

function parseIsoDate(iso: string): [number, number, number] | null {
  const match = ISO_DATE_RE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() !== month - 1
    || check.getUTCDate() !== day
  ) {
    return null;
  }
  return [year, month, day];
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function shiftIsoDate(iso: string, deltaDays: number): string | null {
  const parts = parseIsoDate(iso);
  if (!parts) return null;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function notificationWindow(todayIso: string, horizonDays = 60): { from: string; to: string } {
  const to = shiftIsoDate(todayIso, horizonDays) ?? todayIso;
  return { from: todayIso, to };
}

function formatAmount(cents: number, currency: string, lang: Locale): string {
  try {
    return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'fr-FR', {
      style: 'currency',
      currency,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

function formatShortDate(iso: string, lang: Locale): string {
  const parts = parseIsoDate(iso);
  if (!parts) return iso;
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'fr-FR', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])));
}

function formatMonthLabel(year: number, month: number, lang: Locale): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'fr-FR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function formatReminderMessage(
  items: Occurrence[],
  dueDate: string,
  daysBefore: ReminderDays,
  lang: Locale,
): { title: string; body: string } {
  const dateText = formatShortDate(dueDate, lang);
  if (items.length === 1) {
    const first = items[0];
    const amount = formatAmount(first.amountCents, first.currency, lang);
    const title = daysBefore === 1
      ? mFor(lang, 'localNotif.dueTomorrowSingle')
      : mFor(lang, 'localNotif.dueInDaysSingle', { days: daysBefore });
    const body = mFor(lang, 'localNotif.dueBodySingle', { name: first.name, amount, date: dateText });
    return { title, body };
  }

  const shown = items.slice(0, 2).map((item) => item.name).join(', ');
  const extra = items.length - 2;
  const title = daysBefore === 1
    ? mFor(lang, 'localNotif.dueTomorrowMany', { count: items.length })
    : mFor(lang, 'localNotif.dueInDaysMany', { count: items.length, days: daysBefore });
  const tail = extra === 1
    ? mFor(lang, 'localNotif.dueExtraOne')
    : extra > 1
      ? mFor(lang, 'localNotif.dueExtraMany', { count: extra })
      : '';
  return { title, body: `${shown}${tail} (${dateText})` };
}

/**
 * Calcule les notifications locales d'échéance à planifier : un résumé quotidien à 09:00
 * heure locale par date d'échéance, plafonné sous les limites iOS (64) et Android.
 */
export function planDueNotifications(
  occurrences: Occurrence[],
  prefs: Pick<LocalNotificationPrefs, 'enabled' | 'daysBefore'>,
  options: { now: Date; lang: Locale; maxCount?: number },
): PlannedNotification[] {
  if (!prefs.enabled) return [];

  const grouped = new Map<string, { triggerAt: Date; dueDate: string; items: Occurrence[] }>();

  for (const occurrence of occurrences) {
    if (occurrence.direction !== 'expense') continue;
    const triggerIso = shiftIsoDate(occurrence.date, -prefs.daysBefore);
    if (!triggerIso) continue;
    const parts = parseIsoDate(triggerIso);
    if (!parts) continue;
    const triggerAt = new Date(parts[0], parts[1] - 1, parts[2], REMINDER_HOUR, 0, 0, 0);
    if (triggerAt.getTime() <= options.now.getTime()) continue;

    const existing = grouped.get(triggerIso);
    if (existing) {
      existing.items.push(occurrence);
    } else {
      grouped.set(triggerIso, { triggerAt, dueDate: occurrence.date, items: [occurrence] });
    }
  }

  const limit = options.maxCount ?? MAX_SCHEDULED;
  return [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, limit)
    .map(([triggerIso, group]) => {
      const { title, body } = formatReminderMessage(group.items, group.dueDate, prefs.daysBefore, options.lang);
      return {
        key: `due:${triggerIso}`,
        triggerAt: group.triggerAt,
        dueDate: group.dueDate,
        title,
        body,
      };
    });
}

/**
 * Planifie le rappel mensuel récurrent (en début de mois ou le jour choisi 1..31, à 09:00).
 * Pour les mois plus courts (ex. 31 en février), le rappel part le dernier jour du mois.
 */
export function planMonthlyNotifications(
  prefs: Pick<LocalNotificationPrefs, 'monthlyEnabled' | 'monthlyDay'>,
  options: { now: Date; lang: Locale; count?: number },
): PlannedNotification[] {
  if (!prefs.monthlyEnabled) return [];

  const wantedDay = clampMonthlyDay(prefs.monthlyDay);
  const targetCount = options.count ?? MONTHLY_SCHEDULE_COUNT;
  const startYear = options.now.getFullYear();
  const startMonth = options.now.getMonth() + 1;
  const results: PlannedNotification[] = [];

  for (let offset = 0; results.length < targetCount && offset < targetCount + 2; offset += 1) {
    const totalMonths = (startYear * 12 + (startMonth - 1)) + offset;
    const year = Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    const day = Math.min(wantedDay, daysInMonth(year, month));
    const triggerAt = new Date(year, month - 1, day, REMINDER_HOUR, 0, 0, 0);
    if (triggerAt.getTime() <= options.now.getTime()) continue;

    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const monthLabel = formatMonthLabel(year, month, options.lang);
    const title = mFor(options.lang, 'localNotif.monthlyTitle', { month: monthLabel });
    const body = mFor(options.lang, 'localNotif.monthlyBody', { month: monthLabel });

    results.push({ key: `monthly:${iso}`, triggerAt, dueDate: iso, title, body });
  }

  return results;
}

/** Combine rappels d'échéance et rappels mensuels triés par date de déclenchement. */
export function planLocalNotifications(
  occurrences: Occurrence[],
  prefs: LocalNotificationPrefs,
  options: { now: Date; lang: Locale; maxDueCount?: number; monthlyCount?: number },
): PlannedNotification[] {
  const due = planDueNotifications(occurrences, prefs, {
    now: options.now,
    lang: options.lang,
    maxCount: options.maxDueCount,
  });
  const monthly = planMonthlyNotifications(prefs, {
    now: options.now,
    lang: options.lang,
    count: options.monthlyCount,
  });
  return [...due, ...monthly].sort((a, b) => a.triggerAt.getTime() - b.triggerAt.getTime());
}
