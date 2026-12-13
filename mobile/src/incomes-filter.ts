// Filtrage des revenus par bénéficiaire (#118) : tri selon la langue et remise à zéro si le
// bénéficiaire filtré disparaît après suppression.
export interface BeneficiaryEntry {
  userId: string | null;
  beneficiaryName: string | null;
}

export function beneficiaryKey(income: BeneficiaryEntry): string {
  return income.userId ? `user:${income.userId}` : `name:${income.beneficiaryName}`;
}

export function beneficiaryFilters<T extends BeneficiaryEntry>(
  incomes: readonly T[],
  labelFor: (income: T) => string,
  lang: string,
): [string, string][] {
  return [...new Map(incomes.map((income) => [beneficiaryKey(income), labelFor(income)]))]
    .sort((a, b) => a[1].localeCompare(b[1], lang));
}

export function resolveIncomeFilter(
  currentFilter: string,
  filters: readonly (readonly [string, string])[],
): string {
  if (!currentFilter || filters.length <= 1) return '';
  return filters.some(([key]) => key === currentFilter) ? currentFilter : '';
}

export function filterIncomes<T extends BeneficiaryEntry>(incomes: readonly T[], activeFilter: string): T[] {
  return activeFilter ? incomes.filter((income) => beneficiaryKey(income) === activeFilter) : [...incomes];
}
