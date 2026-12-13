// Échelle des graphiques (#16) : présentation seulement. Les montants viennent tels quels de
// GET /stats/annual ; ici, on choisit des graduations lisibles et la hauteur relative des barres.

/** Graduation « ronde » (1, 2 ou 5 × 10^n) qui couvre max en au plus `steps` pas. */
export function niceScale(max: number, steps = 4): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 0, ticks: [0] };
  const raw = max / steps;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  const count = Math.ceil(max / step);
  return { top: step * count, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

/** Part d'une barre en pourcentage de la graduation haute, jamais négative ni au-delà de 100. */
export function barPercent(value: number, top: number) {
  if (!(top > 0) || !(value > 0)) return 0;
  return Math.min(100, (value / top) * 100);
}

/**
 * Colonne d'un mois (revue UX du 09/12) : les dépenses en bas, puis ce qui reste des revenus, ou le
 * dépassement quand les dépenses passent les revenus. La colonne entière vaut le plus grand des deux.
 */
export function monthStack(expenseCents: number, incomeCents: number) {
  const expense = Math.max(0, expenseCents);
  const income = Math.max(0, incomeCents);
  return {
    spent: Math.min(expense, income),
    left: Math.max(0, income - expense),
    over: Math.max(0, expense - income),
    remainder: income - expense,
  };
}
