import { apiMessage, type AnnualStats, type KalendeApi, type Reference } from './api.ts';
import type { ScopeFilter } from './scope.ts';

export type AnnualApi = Pick<KalendeApi, 'annual' | 'references'>;

export interface AnnualResult {
  year: number;
  scope: ScopeFilter;
  stats: AnnualStats;
}

export interface AnnualState {
  result: AnnualResult | null;
  names: Map<string, string>;
  loading: boolean;
  error: string;
}

/**
 * Ne rend les données du bilan (#144) que si elles correspondent exactement à l'année et au
 * filtre affichés ; évite de montrer des montants d'un autre périmètre pendant un chargement ou
 * après une erreur réseau.
 */
export function visibleAnnualStats(
  result: AnnualResult | null,
  year: number,
  scope: ScopeFilter,
): AnnualStats | null {
  if (!result || result.year !== year || result.scope !== scope) return null;
  return result.stats;
}

export function createAnnualLoader(
  onChange: (state: AnnualState) => void,
  fallbackError: () => string,
) {
  let request = 0;
  // Noms des catégories : lus une fois par session/API, pas à chaque année ou filtre (#137).
  let namesApi: AnnualApi | null = null;
  let state: AnnualState = {
    result: null,
    names: new Map(),
    loading: true,
    error: '',
  };

  function publish(next: AnnualState) {
    state = next;
    onChange(next);
  }

  function cancel() {
    request++;
  }

  async function load(api: AnnualApi, year: number, scope: ScopeFilter) {
    const current = ++request;
    const readCategories = namesApi !== api;
    publish({
      result: null,
      names: readCategories ? new Map() : state.names,
      loading: true,
      error: '',
    });
    try {
      const [answer, categories]: [AnnualStats, Reference[] | null] = await Promise.all([
        api.annual(year, scope === 'all' ? undefined : scope),
        readCategories ? api.references('categories') : Promise.resolve(null),
      ]);
      if (current !== request) return;
      let nextNames = state.names;
      if (categories) {
        nextNames = new Map(categories.map(({ id, name }) => [id, name]));
        namesApi = api;
      }
      publish({
        result: { year, scope, stats: answer },
        names: nextNames,
        loading: false,
        error: '',
      });
    } catch (cause) {
      if (current !== request) return;
      publish({
        result: null,
        names: state.names,
        loading: false,
        error: apiMessage(cause, fallbackError()),
      });
    }
  }

  return {
    cancel,
    load,
    current: () => state,
  };
}
