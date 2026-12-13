// KALENDE_MODE (#85, remplace #71) : standalone (un foyer, connexion par pseudo ; défaut) ou multi
// (plusieurs foyers, connexion par adresse mail ; app.kalende.fr). Les deux s'hébergent soi-même.

export type Mode = 'standalone' | 'multi';

/** Anciens noms (0.4), toujours acceptés : selfhost = standalone, service = multi. */
const ALIASES: Record<string, Mode> = { selfhost: 'standalone', service: 'multi' };

/** Valeur de KALENDE_MODE lue : le mode, et l'ancien nom employé s'il y en a un (à signaler). */
export interface ParsedMode {
  mode: Mode;
  alias: string | null;
}

/** `standalone` par défaut ; selfhost et service acceptés comme anciens noms ; le reste est refusé. */
export function parseModeValue(value: string | undefined): ParsedMode {
  const raw = (value ?? '').trim();
  if (raw === '' || raw === 'standalone') return { mode: 'standalone', alias: null };
  if (raw === 'multi') return { mode: 'multi', alias: null };
  const aliased = Object.hasOwn(ALIASES, raw) ? ALIASES[raw] : undefined;
  if (aliased) return { mode: aliased, alias: raw };
  throw new Error(`KALENDE_MODE=${raw} refusé : indiquer standalone (un seul espace) ou multi (plusieurs espaces).`);
}

export const parseMode = (value: string | undefined): Mode => parseModeValue(value).mode;

/** Mode tel que noté en base : les anciennes valeurs d'une base 0.4 sont lues sous leur nouveau nom. */
export const normalizeMode = (value: string): Mode => parseMode(value);

/** Avertissement pour un ancien nom ; null sinon. */
export const aliasWarning = ({ mode, alias }: ParsedMode): string | null =>
  alias ? `KALENDE_MODE=${alias} est un ancien nom, encore accepté : indiquer KALENDE_MODE=${mode}.` : null;

/** L'inscription publique n'existe qu'en multi. */
export function assertSignupAllowed(mode: Mode, signupOpen: boolean): void {
  if (signupOpen && mode !== 'multi') {
    throw new Error('KALENDE_SIGNUP=open refusé en mode standalone : l’inscription publique demande KALENDE_MODE=multi.');
  }
}
