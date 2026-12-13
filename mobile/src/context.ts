// État partagé par les écrans une fois connecté : client d'API, session, serveur et vue du foyer.
import { createContext, useContext } from 'react';
import type { Commitment, Household, Income, KalendeApi, Meta, Mode, MonthTotal, ScopeFilter, Session, User } from './shared';

export interface Overview {
  household: Household;
  month: MonthTotal;
  today: string;
  commitments: Commitment[];
  /** Dates de début des abonnements et revenus : borne du retour en arrière sur la carte du mois. */
  startDates: string[];
}

export interface ServerInfo {
  mode: Mode;
  signupOpen: boolean;
  mailEnabled: boolean;
  iconLibrary: boolean;
  demo: Meta['demo'] | null;
  version: string;
}

export interface AppState {
  api: KalendeApi;
  session: Session;
  server: ServerInfo;
  overview: Overview | null;
  /** Relit la vue du foyer ; `incomes` : lecture des revenus déjà lancée par l'écran, à partager. */
  reload: (incomes?: Promise<Income[]>) => Promise<void>;
  admin: boolean;
  logout: () => Promise<void>;
  endSession: (notice: string) => void;
  changeServer: () => void;
  onAccountChanged: (user: User) => void;
  /** Change la langue de l'interface (redessine tout). */
  relocalize: () => void;
  /** Filtre Tout / Perso / Pro de la session (#131), ignoré si l'option pro/perso est coupée. */
  scopeFilter: ScopeFilter;
  setScopeFilter: (next: ScopeFilter) => void;
  /** Rouvre l'assistant d'accueil et de chargement des données par défaut. */
  openOnboarding: () => void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp() {
  const state = useContext(AppContext);
  if (!state) throw new Error('useApp hors de AppContext');
  return state;
}
