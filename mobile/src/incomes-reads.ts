// Lectures des revenus : une seule requête GET /incomes par opération, partagée entre l'écran
// Revenus et la vue du foyer (accueil, calendrier). L'enregistrement n'en fait pas partie.
import { createLatestRequest } from './latest-request.ts';
import type { Commitment, Currencies, Income, KalendeApi, Reference, UserSummary } from './shared.ts';

export interface IncomeReferences {
  users: UserSummary[];
  types: Reference[];
  currencies: Currencies | null;
}

export interface IncomesView {
  onStart: () => void;
  onIncomes: (incomes: Income[]) => void;
  onReferences: (references: IncomeReferences) => void;
  onError: (cause: unknown) => void;
  onEnd: () => void;
}

type IncomesApi = Pick<KalendeApi, 'incomes' | 'users' | 'references' | 'currencies'>;
type OverviewApi = Pick<KalendeApi, 'household' | 'commitments' | 'incomes'>;
type Reload = (incomes: Promise<Income[]>) => Promise<void>;

export function createIncomesReader(view: IncomesView) {
  const requests = createLatestRequest();
  // Membres, types et devises : à relire tant qu'une lecture complète n'a pas abouti.
  let referencesRead = false;

  async function show(incomes: Promise<Income[]>, references: Promise<IncomeReferences> | null) {
    const isCurrent = requests.start();
    view.onStart();
    try {
      const [list, refs] = await Promise.all([incomes, references]);
      if (!isCurrent()) return;
      if (refs) {
        view.onReferences(refs);
        referencesRead = true;
      }
      view.onIncomes(list);
    } catch (cause) {
      if (isCurrent()) view.onError(cause);
    } finally {
      if (isCurrent()) view.onEnd();
    }
  }

  async function readReferences(api: IncomesApi): Promise<IncomeReferences> {
    const [users, types, currencies] = await Promise.all([
      api.users(), api.references('income-types'), api.currencies().catch(() => null),
    ]);
    return { users, types, currencies };
  }

  return {
    /** Ouverture de l'écran : la vue du foyer vient d'être lue, elle n'est pas relue. */
    open(api: IncomesApi) {
      referencesRead = false;
      return show(api.incomes(), readReferences(api));
    },
    /** Geste d'actualisation ou nouvelle tentative : tout relire. */
    async refresh(api: IncomesApi, reload: Reload) {
      referencesRead = false;
      const incomes = api.incomes();
      await Promise.all([show(incomes, readReferences(api)), reload(incomes)]);
    },
    /** Après un ajout, une modification ou une suppression : les listes déjà lues restent valables. */
    async afterChange(api: IncomesApi, reload: Reload) {
      const incomes = api.incomes();
      await Promise.all([show(incomes, referencesRead ? null : readReferences(api)), reload(incomes)]);
    },
    close: requests.invalidate,
  };
}

/** Foyer, abonnements et revenus de la vue du foyer ; `null` si les revenus n'ont pas pu être lus. */
export function readOverviewEntries(client: OverviewApi, incomes: Promise<Income[]> = client.incomes()) {
  return Promise.all([client.household(), client.commitments(), incomes.catch(() => null)]);
}

/** Dates de début ; sans lecture des revenus, les dates déjà connues sont gardées. */
export function overviewStartDates(
  commitments: readonly Commitment[], incomes: readonly Income[] | null, previous: readonly string[] = [],
): string[] {
  const dates = [...commitments, ...(incomes ?? [])].map(({ schedule }) => schedule.anchorDate);
  return incomes ? dates : [...new Set([...dates, ...previous])];
}

/** Remplace le revenu modifié par la réponse du serveur, ou l'ajoute. */
export function withIncome(incomes: readonly Income[], saved: Income): Income[] {
  return incomes.some(({ id }) => id === saved.id)
    ? incomes.map((income) => income.id === saved.id ? saved : income)
    : [...incomes, saved];
}
