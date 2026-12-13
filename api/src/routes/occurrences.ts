import type { FastifyPluginAsync } from 'fastify';
import { invalid } from '../problem.ts';
import { occurrencesBetween } from '../recurrence.ts';
import { convertCents, loadRates } from '../rates.ts';
import { loadEntries } from '../entries.ts';
import { getHousehold } from './household.ts';
import { householdOf } from '../users.ts';

const MAX_DAYS = 731;
const DAY_MS = 86_400_000;

// Échéances d'une période, bornes incluses, triées par date (#13).
export const occurrenceRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.get<{ Querystring: { from: string; to: string; direction?: 'expense' | 'income' } }>(
    '/occurrences',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['from', 'to'],
          properties: {
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
            direction: { enum: ['expense', 'income'] },
          },
        },
      },
    },
    async (request) => {
      const { from, to, direction } = request.query;
      if (to < from) throw invalid('to', 'antérieure à from', 'validation_failed', 'before_from');
      const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS + 1;
      if (days > MAX_DAYS) throw invalid('to', `${MAX_DAYS} jours au plus`, 'validation_failed', 'range_too_long', { limit: MAX_DAYS, unit: 'day' });

      const householdId = householdOf(request);
      const entries = await loadEntries(db, direction ? { householdId, direction } : { householdId });
      const { currency: householdCurrency } = await getHousehold(db, householdId);
      const rates = await loadRates(db);
      const result = [];
      for (const entry of entries) {
        for (const occurrence of occurrencesBetween(entry.revisions, entry.end_date, from, to)) {
          result.push({
            entryId: entry.id,
            direction: entry.direction,
            name: entry.name,
            date: occurrence.date,
            amountCents: occurrence.amountCents,
            currency: entry.currency,
            // Montant dans la devise du foyer (#82), au dernier taux connu ; null sans taux.
            householdAmountCents: convertCents(occurrence.amountCents, entry.currency.trim(), householdCurrency, rates),
            categoryId: entry.category_id,
            userId: entry.user_id,
            beneficiaryName: entry.beneficiary_name,
            professional: entry.professional,
          });
        }
      }
      return result.sort((a, b) => (a.date === b.date ? a.name.localeCompare(b.name, 'fr') : a.date < b.date ? -1 : 1));
    },
  );
};
