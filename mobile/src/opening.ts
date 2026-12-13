// Ouverture de l'app : le mot « Kalende » en fondu entrant, puis fondu sortant vers l'app.
// Logique sans React Native, testée dans test/opening.test.mjs ; l'affichage est dans Opening.tsx.

/** Durées en millisecondes : environ 0,9 s au total quand l'app est déjà prête. */
export const OPENING_TIMING = { fadeIn: 350, hold: 200, fadeOut: 350 } as const;

/** Mêmes valeurs que palette() de theme.tsx (fond, accent bleu roi) et que plugins/with-launch-screen.mjs. */
export const OPENING_COLORS = {
  light: { bg: '#f5f6f8', word: '#1d4ed8' },
  dark: { bg: '#17181b', word: '#93c5fd' },
} as const;

/** Famille embarquée par expo-font (assets/fonts/BricolageGrotesque-700.ttf). */
export const OPENING_FONT = 'BricolageGrotesque-700';

export type OpeningPhase = 'in' | 'hold' | 'out' | 'done';

/**
 * Phase suivante, appelée à chaque fin d'étape ou quand l'app devient prête.
 * - Le mot reste affiché (« hold ») tant que l'app n'est pas prête, sans limite.
 * - Avec « Réduire les animations », pas de fondu : affichage simple, retiré dès que l'app est prête.
 */
export function nextOpeningPhase(phase: OpeningPhase, { ready, reduceMotion, stepDone }: {
  ready: boolean;
  reduceMotion: boolean;
  /** L'animation de la phase en cours est terminée. */
  stepDone: boolean;
}): OpeningPhase {
  if (phase === 'done') return 'done';
  if (reduceMotion) return ready ? 'done' : 'hold';
  if (phase === 'in') return stepDone ? 'hold' : 'in';
  if (phase === 'hold') return stepDone && ready ? 'out' : 'hold';
  return stepDone ? 'done' : 'out';
}

/** Durée totale de l'ouverture si l'app est prête dès le départ (0 avec les animations réduites). */
export function openingDuration(reduceMotion: boolean) {
  return reduceMotion ? 0 : OPENING_TIMING.fadeIn + OPENING_TIMING.hold + OPENING_TIMING.fadeOut;
}
