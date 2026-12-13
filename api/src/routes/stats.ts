import type { FastifyPluginAsync } from 'fastify';
import { invalid } from '../problem.ts';
import { monthBounds, occurrencesBetween, todayIn } from '../recurrence.ts';
import { Month } from '../schemas.ts';
import { convertCents, loadRates, rateDateOf, type Rates } from '../rates.ts';
import { loadEntries, type Entry } from '../entries.ts';
import { getHousehold } from './household.ts';
import { householdOf } from '../users.ts';

const MAX_MONTHS = 60;
const MIN_YEAR = 1970;
const MAX_YEAR = 2200;

function monthIndex(month: string): number {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return y * 12 + m - 1;
}

function monthAt(index: number): string {
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Totaux d'une période, dans la devise du foyer. */
interface Totals {
  expenseCents: number;
  incomeCents: number;
  personalExpenseCents: number;
  professionalExpenseCents: number;
  personalIncomeCents: number;
  professionalIncomeCents: number;
  approximate: boolean;
  expenseApproximate: boolean;
  incomeApproximate: boolean;
  rateDate: string | null;
  missingRates: boolean;
}

const emptyTotals = (): Totals => ({
  expenseCents: 0,
  incomeCents: 0,
  personalExpenseCents: 0,
  professionalExpenseCents: 0,
  personalIncomeCents: 0,
  professionalIncomeCents: 0,
  approximate: false,
  expenseApproximate: false,
  incomeApproximate: false,
  rateDate: null,
  missingRates: false,
});

function addOccurrence(totals: Totals, entry: Entry, cents: number | null, converted: boolean, rateDate: string | null) {
  if (cents === null) {
    totals.missingRates = true;
    return;
  }
  if (converted) {
    totals.approximate = true;
    // « ≈ » par total (#88) : seul le total qui contient une conversion est approximatif.
    if (entry.direction === 'expense') totals.expenseApproximate = true;
    else totals.incomeApproximate = true;
    if (rateDate !== null && (totals.rateDate === null || rateDate < totals.rateDate)) totals.rateDate = rateDate;
  }
  if (entry.direction === 'expense') {
    totals.expenseCents += cents;
    if (entry.professional) totals.professionalExpenseCents += cents;
    else totals.personalExpenseCents += cents;
  } else {
    totals.incomeCents += cents;
    if (entry.professional) totals.professionalIncomeCents += cents;
    else totals.personalIncomeCents += cents;
  }
}

/** Parcourt une fois les échéances de la période et ajoute chacune aux totaux de sa période. */
function totalsBetween(
  entries: Entry[],
  rates: Rates,
  target: string,
  first: string,
  last: string,
  pickTotals: (date: string) => Totals,
  onOccurrence?: (entry: Entry, date: string, cents: number) => void,
): void {
  for (const entry of entries) {
    const from = entry.currency.trim();
    const converted = from !== target;
    const rateDate = rateDateOf(rates, from, target);
    for (const occurrence of occurrencesBetween(entry.revisions, entry.end_date, first, last)) {
      const cents = convertCents(occurrence.amountCents, from, target, rates);
      addOccurrence(pickTotals(occurrence.date), entry, cents, converted, rateDate);
      if (cents !== null) onOccurrence?.(entry, occurrence.date, cents);
    }
  }
}

export const statsRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  // Totaux par mois et dépassement de la limite du foyer (#15, #26).
  app.get<{ Querystring: { from: string; to: string } }>(
    '/stats/monthly',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['from', 'to'],
          properties: { from: Month, to: Month },
        },
      },
    },
    async (request) => {
      const start = monthIndex(request.query.from);
      const end = monthIndex(request.query.to);
      if (end < start) throw invalid('to', 'antérieur à from', 'validation_failed', 'before_from');
      if (end - start + 1 > MAX_MONTHS) throw invalid('to', `${MAX_MONTHS} mois au plus`, 'validation_failed', 'range_too_long', { limit: MAX_MONTHS, unit: 'month' });

      const householdId = householdOf(request);
      const household = await getHousehold(db, householdId);
      const limitCents = household.monthly_limit_cents;
      const proEnabled = household.pro_enabled;
      const entries = await loadEntries(db, { householdId });
      const rates = await loadRates(db);
      const target = household.currency;
      const months = Array.from({ length: end - start + 1 }, emptyTotals);
      const [first] = monthBounds(request.query.from);
      const [, last] = monthBounds(request.query.to);
      totalsBetween(entries, rates, target, first, last, (date) => months[monthIndex(date.slice(0, 7)) - start] as Totals);
      return months.map((totals, offset) => {
        const month = monthAt(start + offset);
        // Avec l'option pro/perso, la limite ne porte que sur le perso (#105).
        const limitExpense = proEnabled ? totals.personalExpenseCents : totals.expenseCents;
        const item = {
          month,
          currency: household.currency,
          expenseCents: totals.expenseCents,
          incomeCents: totals.incomeCents,
          limitCents,
          // Dépassement strict : un total égal à la limite n'est pas un dépassement.
          overLimit: limitCents !== null && limitExpense > limitCents,
          approximate: totals.approximate,
          expenseApproximate: totals.expenseApproximate,
          incomeApproximate: totals.incomeApproximate,
          rateDate: totals.rateDate,
          missingRates: totals.missingRates,
        };
        if (proEnabled) {
          Object.assign(item, {
            byScope: {
              personal: { expenseCents: totals.personalExpenseCents, incomeCents: totals.personalIncomeCents },
              professional: { expenseCents: totals.professionalExpenseCents, incomeCents: totals.professionalIncomeCents },
            },
          });
        }
        return item;
      });
    },
  );

  // Totaux de l'année civile (#15) : par catégorie, par mois (évolution) et comparés à l'année
  // précédente. Échéances futures comprises : c'est aussi l'estimation annuelle (computedOn).
  app.get<{ Querystring: { year: string; scope?: 'personal' | 'professional' } }>(
    '/stats/annual',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['year'],
          // Paramètre de requête : texte (les types ne sont jamais convertis), bornes vérifiées ensuite.
          properties: {
            year: { type: 'string', pattern: '^[0-9]{4}$' },
            scope: { type: 'string', enum: ['personal', 'professional'] },
          },
        },
      },
    },
    async (request) => {
      const { scope } = request.query;
      const year = Number(request.query.year);
      if (year < MIN_YEAR || year > MAX_YEAR) {
        throw invalid('year', `de ${MIN_YEAR} à ${MAX_YEAR}`, 'validation_failed', 'out_of_range', { min: MIN_YEAR, max: MAX_YEAR });
      }
      const householdId = householdOf(request);
      const household = await getHousehold(db, householdId);
      if (scope !== undefined && !household.pro_enabled) {
        throw invalid('scope', 'option pro/perso désactivée pour cet espace', 'validation_failed', 'scope_disabled');
      }
      const allEntries = await loadEntries(db, { householdId });
      const entries = scope === undefined ? allEntries : allEntries.filter((entry) => entry.professional === (scope === 'professional'));
      const rates = await loadRates(db);
      const target = household.currency;
      const pad = (n: number) => String(n).padStart(4, '0');

      const months = Array.from({ length: 12 }, (_, i) => ({ month: `${pad(year)}-${String(i + 1).padStart(2, '0')}`, expenseCents: 0, incomeCents: 0 }));
      const byCategory = new Map<string | null, number>();
      const totals = emptyTotals();
      totalsBetween(entries, rates, target, `${pad(year)}-01-01`, `${pad(year)}-12-31`, () => totals, (entry, date, cents) => {
        const month = months[Number(date.slice(5, 7)) - 1] as { expenseCents: number; incomeCents: number };
        if (entry.direction === 'expense') {
          month.expenseCents += cents;
          byCategory.set(entry.category_id, (byCategory.get(entry.category_id) ?? 0) + cents);
        } else {
          month.incomeCents += cents;
        }
      });
      const previous = emptyTotals();
      totalsBetween(entries, rates, target, `${pad(year - 1)}-01-01`, `${pad(year - 1)}-12-31`, () => previous);

      return {
        year,
        computedOn: todayIn(household.timezone, app.now()),
        currency: target,
        expenseCents: totals.expenseCents,
        incomeCents: totals.incomeCents,
        // Plus grosses dépenses d'abord ; categoryId null : abonnements sans catégorie.
        byCategory: [...byCategory]
          .map(([categoryId, expenseCents]) => ({ categoryId, expenseCents }))
          .sort((a, b) => b.expenseCents - a.expenseCents || String(a.categoryId).localeCompare(String(b.categoryId))),
        byMonth: months,
        previousYear: { year: year - 1, expenseCents: previous.expenseCents, incomeCents: previous.incomeCents },
        ...(household.pro_enabled
          ? {
              byScope: {
                personal: { expenseCents: totals.personalExpenseCents, incomeCents: totals.personalIncomeCents },
                professional: { expenseCents: totals.professionalExpenseCents, incomeCents: totals.professionalIncomeCents },
              },
            }
          : {}),
        approximate: totals.approximate,
        expenseApproximate: totals.expenseApproximate,
        incomeApproximate: totals.incomeApproximate,
        rateDate: totals.rateDate,
        missingRates: totals.missingRates,
      };
    },
  );
};
