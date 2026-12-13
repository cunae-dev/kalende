import { trimTrailingSlashes } from '../text.ts';
import type { SmtpConfig } from './mailer.ts';

/**
 * Origine http(s) normalisée (hôte en minuscules, port par défaut retiré), ou null si la valeur
 * porte autre chose que le schéma, l'hôte et le port : chemin, requête, fragment ou identifiants.
 */
export function parsePublicOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    const bare =
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.href === `${url.origin}/` &&
      // Après « schéma:// », aucune barre : un chemin comme /a/.. serait sinon effacé par URL.
      !value.slice(url.protocol.length + 2).includes('/');
    return bare ? url.origin : null;
  } catch {
    return null;
  }
}

export interface MailConfig {
  smtp: SmtpConfig | null;
  secret: string;
  publicUrl: string;
}

type Env = Record<string, string | undefined>;

/**
 * Lit la configuration des mails. Sans SMTP_HOST, aucun mail ne part : c'est refusé si
 * l'inscription est ouverte, car personne ne pourrait valider son adresse.
 * KALENDE_SECRET (32 caractères au moins) et KALENDE_PUBLIC_URL sont alors obligatoires.
 */
export function parseMailConfig(env: Env, signupOpen: boolean): MailConfig | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) {
    if (signupOpen) throw new Error('KALENDE_SIGNUP=open demande SMTP_HOST : sans mail, personne ne peut valider son adresse.');
    return null;
  }
  const secret = env.KALENDE_SECRET ?? '';
  if (secret.length < 32) {
    throw new Error('KALENDE_SECRET absente ou trop courte (32 caractères au moins, ex. openssl rand -hex 32).');
  }
  const publicUrl = parsePublicOrigin(trimTrailingSlashes((env.KALENDE_PUBLIC_URL ?? '').trim()));
  if (publicUrl === null) {
    throw new Error('KALENDE_PUBLIC_URL absente ou invalide : adresse du web, ex. https://app.kalende.fr.');
  }
  const secure = (env.SMTP_SECURE ?? 'starttls').trim();
  if (secure !== 'tls' && secure !== 'starttls') throw new Error('SMTP_SECURE : tls ou starttls.');
  const port = Number(env.SMTP_PORT ?? (secure === 'tls' ? 465 : 587));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT invalide.');
  const from = env.SMTP_FROM?.trim();
  if (!from) throw new Error('SMTP_FROM absente : adresse d’expédition, ex. Kalende <no-reply@kalende.fr>.');
  return {
    smtp: { host, port, secure, user: env.SMTP_USER || undefined, password: env.SMTP_PASSWORD || undefined, from },
    secret,
    publicUrl,
  };
}
