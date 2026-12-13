// Codes et mots de passe générés par le serveur, et noms d'utilisateur aléatoires.
import { randomInt } from 'node:crypto';

// Base 32 sans I, L, O ni U : rien qui se confonde à la recopie.
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const SETUP_CODE_MIN_LENGTH = 16;

export const randomText = (length: number) =>
  Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** 16 caractères (80 bits) en 4 groupes : code d'installation et mot de passe provisoire. */
export const groupedSecret = () => Array.from({ length: 4 }, () => randomText(4)).join('-');

/** Pseudo d'un compte invité : il ne dit rien des autres comptes. */
export const randomUsername = () => `membre-${randomText(8)}`;

/** Saisie d'un code d'installation : tirets, espaces et casse ignorés. */
export const normalizeSetupCode = (code: string) => code.replace(/[\s-]/g, '').toLowerCase();

/** KALENDE_SETUP_CODE : facultative, 16 caractères au moins hors tirets et espaces. */
export function parseSetupCode(value: string | undefined): string | undefined {
  const raw = (value ?? '').trim();
  if (raw === '') return undefined;
  if (normalizeSetupCode(raw).length < SETUP_CODE_MIN_LENGTH) {
    throw new Error(`KALENDE_SETUP_CODE trop court : ${SETUP_CODE_MIN_LENGTH} caractères au moins.`);
  }
  return raw;
}
