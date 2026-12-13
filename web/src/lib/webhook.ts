// Utilitaires de l'écran Notifications par webhook (#133), sans dépendance Svelte ni DOM.
import type { WebhookConfig, WebhookInput } from './api.ts';
import { intlLocale, type Locale } from './i18n/index.ts';

export type WebhookUrlError = 'required' | 'https' | 'credentials' | 'fragment' | 'port' | 'tooLong';

export interface WebhookDraft {
  url: string;
  active: boolean;
  dueSoon: boolean;
  limitExceeded: boolean;
  secret: string;
  clearSecret: boolean;
}

export interface RandomSource {
  getRandomValues(array: Uint8Array): Uint8Array;
}

const MAX_URL_LENGTH = 2048;

/** Génère un secret hexadécimal aléatoire (64 caractères par défaut) pour signer les appels HMAC. */
export function generateWebhookSecret(bytes = 32, source?: RandomSource): string {
  const provider = source ?? (globalThis as { crypto?: RandomSource }).crypto;
  if (!provider || typeof provider.getRandomValues !== 'function') {
    throw new Error('Générateur aléatoire indisponible dans cet environnement.');
  }
  const buffer = provider.getRandomValues(new Uint8Array(bytes));
  return Array.from(buffer, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Contrôle syntaxique local aligné sur le contrat HTTPS (#133) : le serveur vérifie aussi le DNS. */
export function validateWebhookUrl(raw: string): WebhookUrlError | null {
  const value = raw.trim();
  if (!value) return 'required';
  if (value.length > MAX_URL_LENGTH) return 'tooLong';

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'https';
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) return 'https';
  if (parsed.username !== '' || parsed.password !== '') return 'credentials';
  if (parsed.hash !== '') return 'fragment';
  if (parsed.port !== '' && parsed.port !== '443') return 'port';
  return null;
}

/** Prépare le corps de PUT /notifications/webhook : secret omis = inchangé, null = supprimé. */
export function buildWebhookInput(draft: WebhookDraft): WebhookInput {
  const base: WebhookInput = {
    url: draft.url.trim(),
    active: draft.active,
    events: {
      dueSoon: draft.dueSoon,
      limitExceeded: draft.limitExceeded,
    },
  };
  if (draft.clearSecret) return { ...base, secret: null };
  const secret = draft.secret.trim();
  if (secret !== '') return { ...base, secret };
  return base;
}

/** Vrai si le formulaire diffère de la configuration enregistrée (bloque « Envoyer un test » avant sauvegarde). */
export function webhookDirty(config: WebhookConfig | null, draft: WebhookDraft): boolean {
  if (!config) return draft.url.trim() !== '' || draft.secret.trim() !== '';
  return (
    draft.url.trim() !== config.url ||
    draft.active !== config.active ||
    draft.dueSoon !== config.events.dueSoon ||
    draft.limitExceeded !== config.events.limitExceeded ||
    draft.secret.trim() !== '' ||
    draft.clearSecret
  );
}

/** Formate la date ISO de dernière tentative dans la langue de l'interface. */
export function formatWebhookTime(iso: string, lang?: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
