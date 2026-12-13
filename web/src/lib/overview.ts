// Données de l'accueil : une seule lecture de chaque ressource par rafraîchissement.
import type { Commitment, Household, Income, KalendeApi, MonthTotal } from './api.ts';
import { householdDate } from './format.ts';
import { emptyMonth } from './month-nav.ts';
import { mayOnboard, needsOnboarding, type OnboardingContext } from './onboarding.ts';

export interface Overview {
  household: Household;
  month: MonthTotal;
  today: string;
  commitments: Commitment[];
  /** Dates de début des abonnements et revenus : borne de la navigation par mois (#109). */
  startDates: string[];
}

type OverviewApi = Pick<KalendeApi, 'household' | 'commitments' | 'incomes' | 'month' | 'references'>;
type Account = Pick<OnboardingContext, 'admin' | 'demo' | 'skipped'>;

/**
 * Lit l'accueil. `incomes` : lecture des revenus déjà lancée par l'écran Revenus, partagée plutôt
 * que refaite. Le mois n'attend que l'espace (fuseau), les moyens de paiement que les abonnements.
 */
export async function readOverview(client: OverviewApi, account: Account, incomes: Promise<Income[]> = client.incomes()) {
  const household = client.household();
  const commitments = client.commitments();
  const month = household.then(async ({ timezone, currency, monthlyLimitCents }) => {
    const today = householdDate(timezone);
    const current = today.slice(0, 7);
    // L'API renvoie des zéros pour un mois sans échéance ; repli si la réponse arrivait vide (#109).
    return { today, total: (await client.month(current))[0] ?? emptyMonth(current, currency, monthlyLimitCents) };
  });
  const onboarding = commitments.then(async ({ length }) => {
    const context = { ...account, commitments: length };
    if (!mayOnboard(context)) return false;
    // Liste lue seulement si l'accueil reste possible ; illisible, on n'insiste pas.
    const paymentMethods = await client.references('payment-methods').then((list) => list.length, () => null);
    return needsOnboarding({ ...context, paymentMethods });
  });
  const [home, subscriptions, earnings, { today, total }, showOnboarding] = await Promise.all([
    household, commitments, incomes, month, onboarding,
  ]);
  const overview: Overview = {
    household: home, month: total, commitments: subscriptions, today,
    startDates: [...subscriptions, ...earnings].map(({ schedule }) => schedule.anchorDate),
  };
  return { overview, onboarding: showOnboarding };
}
