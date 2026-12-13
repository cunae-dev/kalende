// Reste du mois sur l'accueil : revenus prévus moins dépenses récurrentes du même mois, à partir des
// deux totaux déjà renvoyés par /stats/monthly (aucun calcul métier en plus). Négatif : les charges
// dépassent les revenus ; l'état est écrit, pas seulement coloré.
import type { MonthTotal } from './api.ts';

export type RemainderState = 'positive' | 'zero' | 'negative';

export function monthRemainder(month: Pick<MonthTotal, 'incomeCents' | 'expenseCents'>) {
  const cents = month.incomeCents - month.expenseCents;
  const state: RemainderState = cents > 0 ? 'positive' : cents < 0 ? 'negative' : 'zero';
  return { cents, state };
}

/** Dépenses comparées à la limite : le perso seul quand l'option pro/perso est active (#105). */
export function limitedExpense(month: Pick<MonthTotal, 'expenseCents' | 'byScope'>) {
  return month.byScope ? month.byScope.personal.expenseCents : month.expenseCents;
}

type Approximation = Pick<MonthTotal, 'approximate' | 'expenseApproximate' | 'incomeApproximate'>;

/**
 * « ≈ » ligne par ligne (#88, #137) : une dépense convertie ne rend pas les revenus approximatifs.
 * Le reste dépend des deux. Serveur sans le détail : le drapeau global vaut pour toutes les lignes.
 */
export function monthApprox(month: Approximation) {
  const expense = month.expenseApproximate ?? month.approximate;
  const income = month.incomeApproximate ?? month.approximate;
  return { expense, income, remainder: expense || income };
}

/**
 * Mois affiché à relire quand la page recharge le mois courant (ajout, suppression…) : sans cela,
 * un autre mois garde ses anciens totaux (#137). null : rien d'autre que le mois courant.
 */
export function monthToRefresh(shown: string | null, current: string) {
  return shown !== null && shown !== current ? shown : null;
}
