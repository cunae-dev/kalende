// Accueil d'un nouveau foyer (#104) : l'admin y déclare ses moyens de paiement (une carte, un
// prélèvement, un virement… chacun avec un nom libre, jamais de numéro). L'écran se montre tant que
// le foyer n'a ni moyen de paiement ni abonnement, et tant que l'admin ne l'a pas passé sur ce navigateur :
// aucun drapeau côté serveur, aucune route nouvelle.
import { normalizeSearch } from './choice.ts';
import type { MessageKey } from './i18n/index.ts';
import { browserStorage } from './storage.ts';

export const onboardingSteps = ['welcome', 'methods', 'done'] as const;
export type OnboardingStep = typeof onboardingSteps[number];

/** Suggestions à toucher pour aller vite ; chacune reste renommable ensuite. */
export const suggestionKeys = [
  'onboarding.suggest.personalCard',
  'onboarding.suggest.jointCard',
  'onboarding.suggest.proCard',
  'onboarding.suggest.directDebit',
  'onboarding.suggest.transfer',
  'onboarding.suggest.paypal',
] as const satisfies readonly MessageKey[];

export interface OnboardingContext {
  admin: boolean;
  demo: boolean;
  commitments: number;
  /** null : liste pas encore lue (ou illisible) ; on ne montre rien dans le doute. */
  paymentMethods: number | null;
  skipped: boolean;
}

/** Faut-il lire la liste des moyens de paiement ? Évite un appel pour la plupart des sessions. */
export function mayOnboard({ admin, demo, commitments, skipped }: Omit<OnboardingContext, 'paymentMethods'>) {
  return admin && !demo && commitments === 0 && !skipped;
}

export function needsOnboarding(context: OnboardingContext) {
  return mayOnboard(context) && context.paymentMethods === 0;
}

/** Suggestions pas encore ajoutées (comparaison sans accents ni casse). */
export function remainingSuggestions<S extends { label: string }>(suggestions: readonly S[], added: readonly { name: string }[]) {
  const taken = new Set(added.map(({ name }) => normalizeSearch(name)));
  return suggestions.filter(({ label }) => !taken.has(normalizeSearch(label)));
}

/** Un nom déjà présent (sans accents ni casse), pour prévenir avant l'appel. */
export function alreadyAdded(name: string, added: readonly { name: string }[]) {
  const wanted = normalizeSearch(name);
  return added.some((item) => normalizeSearch(item.name) === wanted);
}

export function stepNumber(step: OnboardingStep) {
  return onboardingSteps.indexOf(step) + 1;
}

const key = (accountId: string) => `kalende.onboarding.${accountId}`;

type OnboardingStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readSkipped(accountId: string, storage: OnboardingStorage | null = browserStorage()) {
  try {
    return storage?.getItem(key(accountId)) === 'done';
  } catch {
    return false;
  }
}

export function saveSkipped(accountId: string, storage: OnboardingStorage | null = browserStorage()) {
  try {
    storage?.setItem(key(accountId), 'done');
  } catch {
    // Navigation privée ou stockage plein : l'écran reviendra, sans autre gêne.
  }
}

/** Animations : aucune quand le système demande moins de mouvement. */
export function prefersReducedMotion(media: ((query: string) => { matches: boolean }) | undefined = globalThis.matchMedia) {
  try {
    return !!media?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
