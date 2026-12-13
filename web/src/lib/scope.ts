// Filtre Tout / Perso / Pro (#131) : n'existe qu'avec l'option pro/perso du foyer. Gardé le temps de
// la session de l'onglet (sessionStorage), jamais dans l'URL. Aucun calcul métier ici : les totaux
// filtrés viennent du serveur (byScope du mois, paramètre scope du bilan).
import type { MonthTotal } from './api.ts';
import { browserStorage } from './storage.ts';

export const scopeFilters = ['all', 'personal', 'professional'] as const;
export type ScopeFilter = typeof scopeFilters[number];
export type Scope = Exclude<ScopeFilter, 'all'>;

const key = 'kalende.scope-filter';

type ScopeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readScopeFilter(storage: ScopeStorage | null = browserStorage('session')): ScopeFilter {
  try {
    const value = storage?.getItem(key);
    return scopeFilters.includes(value as ScopeFilter) ? value as ScopeFilter : 'all';
  } catch {
    return 'all';
  }
}

export function saveScopeFilter(filter: ScopeFilter, storage: ScopeStorage | null = browserStorage('session')) {
  try {
    if (filter === 'all') storage?.removeItem(key);
    else storage?.setItem(key, filter === 'personal' ? 'personal' : 'professional');
  } catch {
    // Stockage bloqué : le choix vaut jusqu'au rechargement de la page.
  }
}

/** Filtre réellement appliqué : « Tout » quand l'option pro/perso est coupée. */
export function effectiveScope(filter: ScopeFilter, proEnabled: boolean): ScopeFilter {
  return proEnabled ? filter : 'all';
}

/** Une ligne (abonnement, revenu) appartient-elle au périmètre affiché ? */
export function inScope(item: { professional?: boolean }, filter: ScopeFilter) {
  if (filter === 'all') return true;
  return filter === 'professional' ? item.professional === true : item.professional !== true;
}

/** Dépenses et revenus du mois pour le périmètre, tels que renvoyés par le serveur (byScope). */
export function monthFigures(month: Pick<MonthTotal, 'expenseCents' | 'incomeCents' | 'byScope'>, filter: ScopeFilter) {
  if (filter === 'all' || !month.byScope) return { expenseCents: month.expenseCents, incomeCents: month.incomeCents };
  return { ...month.byScope[filter] };
}
