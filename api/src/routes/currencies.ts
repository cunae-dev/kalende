// Devises utilisables pour un abonnement ou un revenu (#82) : celle du foyer, et toute devise à
// 2 décimales dont le taux est connu (si celui de la devise du foyer l'est aussi).
import type { FastifyPluginAsync } from 'fastify';
import type { Db } from '../db.ts';
import { ApiError } from '../problem.ts';
import { convertible, isCentCurrency, loadRates } from '../rates.ts';
import { assertCurrency } from '../schemas.ts';
import { householdOf } from '../users.ts';
import { getHousehold } from './household.ts';

/** Devise d'un abonnement ou d'un revenu : 422 si elle ne peut pas être convertie dans celle du foyer. */
export async function assertEntryCurrency(db: Pick<Db, 'query'>, householdCurrency: string, currency: string, ratesEnabled: boolean): Promise<void> {
  if (currency === householdCurrency) return;
  assertCurrency(currency);
  if (!ratesEnabled || !convertible(await loadRates(db), currency, householdCurrency)) {
    throw new ApiError(422, 'no_exchange_rate', [{ field: 'currency', code: 'no_exchange_rate', message: 'aucun taux connu pour cette devise' }]);
  }
}

export const currencyRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.get('/currencies', async (request) => {
    const household = await getHousehold(db, householdOf(request));
    const rates = app.ratesEnabled ? await loadRates(db) : null;
    const codes = new Set([household.currency]);
    if (rates?.has(household.currency)) {
      for (const code of rates.keys()) if (isCentCurrency(code)) codes.add(code);
    }
    return {
      householdCurrency: household.currency,
      currencies: [...codes].sort((a, b) => a.localeCompare(b)).map((code) => ({
        code,
        rateDate: code === household.currency ? null : (rates?.get(code)?.rateDate ?? null),
      })),
    };
  });
};
