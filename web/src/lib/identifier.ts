// Identifiant de connexion selon le serveur (#60) : adresse sur le service, pseudo chez soi,
// pseudo ou adresse chez soi quand l'envoi de mails est réglé.
import type { Mode } from './api.ts';
import { t } from './i18n/index.ts';

export interface IdentifierKind {
  label: string;
  /** Message d'un refus de connexion, sans dire lequel des deux est faux. */
  wrong: string;
  /** Type du champ : email seulement quand seule une adresse est acceptée. */
  type: 'email' | 'text';
}

export function identifierKind(mode: Mode, mailEnabled: boolean): IdentifierKind {
  if (mode === 'multi') return { label: t('acc.email'), wrong: t('login.wrong.email'), type: 'email' };
  return mailEnabled
    ? { label: t('login.usernameOrEmail'), wrong: t('login.wrong.both'), type: 'text' }
    : { label: t('acc.username'), wrong: t('login.wrong.username'), type: 'text' };
}

/** Règle du pseudo (0.2, #60) : 3 à 50 caractères parmi lettres, chiffres, point, tiret, souligné. */
export const usernamePattern = '[A-Za-z0-9._\\-]{3,50}';

/**
 * Adresse saisie par l'admin chez soi (premier lancement, membre avec mot de passe provisoire, #72) :
 * non confirmée ; avec les mails, un lien de confirmation part aussitôt.
 */
export function adminEmailNote(mailEnabled: boolean) {
  return mailEnabled
    ? t('email.adminNote.mail')
    : t('email.adminNote.noMail');
}
