// Filtre Tout / Perso / Pro (#131, ScopeFilterControl.svelte du web).
// Affiché uniquement lorsque l'option pro/perso du foyer est active.
import { useApp } from '../context';
import { scopeFilters, t, type ScopeFilter } from '../shared';
import { Chips } from '../ui';

const labels = {
  all: 'scope.all',
  personal: 'scope.personal',
  professional: 'scope.professional',
} as const;

export function ScopeFilterControl() {
  const { overview, scopeFilter, setScopeFilter } = useApp();
  if (!overview?.household.proEnabled) return null;
  return (
    <Chips
      legend={t('scope.legend')}
      value={scopeFilter}
      onChange={(value) => setScopeFilter(value as ScopeFilter)}
      options={scopeFilters.map((value) => ({ value, label: t(labels[value]) }))}
    />
  );
}
