import { createHmac } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { transaction, type Db } from '../db.ts';
import type { SignupOutcome } from '../routes/session.ts';
import type { InviteOutcome } from '../routes/users.ts';
import { issueToken, TOKEN_TTL_MINUTES, type TokenPurpose } from '../tokens.ts';
import { trimTrailingSlashes } from '../text.ts';
import type { Mode } from '../mode.ts';
import { localeOf, type Locale } from '../locale.ts';
import { findByIdentifier, normalizeEmail, type UserRow } from '../users.ts';
import type { Mailer } from './mailer.ts';
import { MAILS_DIR, renderMail, type MailUsage, type MailVariables } from './templates.ts';

/** 3 mails par adresse et par heure, tous usages confondus (relecture de !23). */
export const MAILS_PER_ADDRESS_PER_HOUR = 3;

export interface MailServiceOptions {
  db: Db;
  /** null : envoi non configuré (SMTP_HOST absent), les mails sont seulement signalés. */
  mailer: Mailer | null;
  /** KALENDE_SECRET : clé des codes et des empreintes d'adresse. */
  secret: string;
  /** KALENDE_PUBLIC_URL, sans barre finale : base des liens. */
  publicUrl: string;
  templatesDir?: URL;
}

type Log = Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
const silent: Log = { info: () => {}, warn: () => {}, error: () => {} };

const DURATION: Record<Locale, { hours: string; minutes: string }> = {
  fr: { hours: 'heures', minutes: 'minutes' },
  en: { hours: 'hours', minutes: 'minutes' },
  de: { hours: 'Stunden', minutes: 'Minuten' },
  es: { hours: 'horas', minutes: 'minutos' },
  nl: { hours: 'uur', minutes: 'minuten' },
  pt: { hours: 'horas', minutes: 'minutos' },
  it: { hours: 'ore', minutes: 'minuti' },
  pl: { hours: 'godziny', minutes: 'minut' },
  sv: { hours: 'timmar', minutes: 'minuter' },
  cs: { hours: 'hodin', minutes: 'minut' },
  da: { hours: 'timer', minutes: 'minutter' },
};

/** Durée de validité dans la langue du mail (#83). */
const expiresIn = (purpose: TokenPurpose, locale: Locale) => {
  const minutes = TOKEN_TTL_MINUTES[purpose];
  const words = DURATION[locale];
  return minutes % 60 === 0 ? `${minutes / 60} ${words.hours}` : `${minutes} ${words.minutes}`;
};

/**
 * Envoi des mails hors de la requête : la réponse (202 identique) part avant, pour que la durée
 * ne trahisse pas l'existence d'un compte. Aucune adresse, aucun jeton ni code dans les journaux.
 */
export class MailService {
  readonly #options: MailServiceOptions;
  readonly #pending = new Set<Promise<void>>();
  #log: Log = silent;

  constructor(options: MailServiceOptions) {
    this.#options = { ...options, publicUrl: trimTrailingSlashes(options.publicUrl) };
  }

  /** Journal de l'application, branché par buildApp. */
  useLogger(log: Log): void {
    this.#log = log;
  }

  /** Attend la fin des envois en cours (tests, arrêt du serveur). */
  async idle(): Promise<void> {
    while (this.#pending.size > 0) await Promise.allSettled([...this.#pending]);
  }

  #background(usage: string, job: () => Promise<void>): void {
    const run = job()
      .catch((error: { code?: string; responseCode?: number }) => {
        this.#log.error({ usage, code: error.code, responseCode: error.responseCode }, 'mail non envoyé');
      })
      .finally(() => this.#pending.delete(run));
    this.#pending.add(run);
  }

  #emailHash(email: string): string {
    return createHmac('sha256', this.#options.secret).update(`mail:${normalizeEmail(email)}`).digest('hex');
  }

  /** Compte l'envoi ; faux si l'adresse a déjà reçu 3 mails dans l'heure (rien n'est envoyé). */
  async #allowed(email: string, usage: MailUsage): Promise<boolean> {
    const hash = this.#emailHash(email);
    // Verrou par adresse : des envois simultanés ne dépassent pas la limite.
    const allowed = await transaction(this.#options.db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [hash]);
      const { rows } = await client.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM mail_log WHERE email_hash = $1 AND created_at > now() - interval '1 hour'",
        [hash],
      );
      if ((rows[0]?.n ?? 0) >= MAILS_PER_ADDRESS_PER_HOUR) return false;
      await client.query('INSERT INTO mail_log (email_hash, purpose) VALUES ($1, $2)', [hash, usage]);
      return true;
    });
    if (!allowed) this.#log.warn({ usage }, 'limite de mails par adresse atteinte');
    return allowed;
  }

  /**
   * La limite est vérifiée d'abord, les variables (lien, code) préparées seulement si le mail part :
   * une demande bloquée ne remplace ni ne détruit le lien déjà reçu (#74).
   */
  async #deliver(usage: MailUsage, to: string, locale: Locale, variables: () => Promise<MailVariables>): Promise<void> {
    if (!(await this.#allowed(to, usage))) return;
    const mail = await renderMail(usage, await variables(), this.#options.templatesDir ?? MAILS_DIR, locale);
    if (!this.#options.mailer) {
      this.#log.warn({ usage }, 'envoi de mails non configuré (SMTP_HOST) : mail non envoyé');
      return;
    }
    await this.#options.mailer.send({ to, ...mail });
    this.#log.info({ usage }, 'mail envoyé');
  }

  #link(path: string, token: string): string {
    return `${this.#options.publicUrl}${path}?token=${encodeURIComponent(token)}`;
  }

  async #sendVerification(user: UserRow): Promise<void> {
    const { db, secret } = this.#options;
    const locale = localeOf(user.locale);
    await this.#deliver('verify-email', user.email as string, locale, async () => {
      const { token, code } = await issueToken(db, secret, user.id, 'verify_email', true, user.email);
      return {
        displayName: user.display_name,
        code: code as string,
        link: this.#link('/valider', token),
        expiresIn: expiresIn('verify_email', locale),
      };
    });
  }

  /** « Compte existant » : dans la langue du compte qui tient l'adresse. */
  async #sendAccountExists(email: string): Promise<void> {
    const { rows } = await this.#options.db.query<{ locale: string | null }>(
      'SELECT locale FROM app_user WHERE lower(email) = $1',
      [normalizeEmail(email)],
    );
    await this.#deliver('account-exists', email, localeOf(rows[0]?.locale), async () => ({ link: `${this.#options.publicUrl}/` }));
  }

  /** Après une inscription : validation (nouvelle ou remplacée), ou « compte existant ». */
  signup(outcome: SignupOutcome): void {
    this.#background('signup', async () => {
      if (outcome.kind === 'exists') await this.#sendAccountExists(outcome.user.email as string);
      else await this.#sendVerification(outcome.user);
    });
  }

  /**
   * Après une invitation : lien pour choisir son mot de passe (72 h), lien pour rejoindre l'espace
   * avec son compte existant (72 h, #139), ou « compte existant ».
   */
  invite(outcome: InviteOutcome): void {
    this.#background('invite', async () => {
      if (outcome.kind === 'exists') {
        await this.#sendAccountExists(outcome.address);
        return;
      }
      const { db, secret } = this.#options;
      const { rows } = await db.query<{ name: string }>('SELECT name FROM household WHERE id = $1', [
        outcome.user.household_id,
      ]);
      if (outcome.kind === 'join' && outcome.account) {
        const account = outcome.account;
        const current = await db.query<{ name: string }>('SELECT name FROM household WHERE id = $1', [account.household_id]);
        // Langue du compte existant : c'est lui qui lit le mail.
        const locale = localeOf(account.locale);
        await this.#deliver('join', outcome.address, locale, async () => {
          // Le jeton est celui du compte invité de l'espace : il ne prouve que l'adresse.
          const { token } = await issueToken(db, secret, outcome.user.id, 'invite', false, outcome.address);
          return {
            displayName: account.display_name,
            householdName: rows[0]?.name ?? '',
            currentHouseholdName: current.rows[0]?.name ?? '',
            link: this.#link('/rejoindre', token),
            expiresIn: expiresIn('invite', locale),
          };
        });
        return;
      }
      // Langue du nouveau membre : celle de l'admin qui l'invite, notée à sa création.
      const locale = localeOf(outcome.user.locale);
      await this.#deliver('invite', outcome.address, locale, async () => {
        const { token } = await issueToken(db, secret, outcome.user.id, 'invite', false, outcome.address);
        return {
          displayName: outcome.user.display_name,
          householdName: rows[0]?.name ?? '',
          link: this.#link('/reinitialiser', token),
          expiresIn: expiresIn('invite', locale),
        };
      });
    });
  }

  /**
   * Confirmation d'une adresse du compte (en attente, sinon pas encore vérifiée). Si un autre compte
   * la tient, c'est à elle qu'on le dit : la réponse de l'API ne change pas.
   */
  confirmEmail(userId: string): void {
    this.#background('confirm', async () => {
      const { db, secret } = this.#options;
      const { rows } = await db.query<UserRow>('SELECT * FROM app_user WHERE id = $1 AND disabled_at IS NULL', [userId]);
      const user = rows[0];
      const address = user?.pending_email ?? (user?.email_verified_at === null ? user.email : null);
      if (!user || !address) return;
      const other = await db.query('SELECT 1 FROM app_user WHERE lower(email) = $1 AND id <> $2', [
        normalizeEmail(address),
        user.id,
      ]);
      if (other.rows.length > 0) {
        await this.#sendAccountExists(address);
        return;
      }
      const locale = localeOf(user.locale);
      await this.#deliver('confirm-email', address, locale, async () => {
        const { token } = await issueToken(db, secret, user.id, 'verify_email', false, address);
        return { displayName: user.display_name, link: this.#link('/valider', token), expiresIn: expiresIn('verify_email', locale) };
      });
    });
  }

  /** Renvoi du mail de validation : seulement pour une inscription en attente. */
  resendVerification(email: string): void {
    this.#background('resend', async () => {
      const { rows } = await this.#options.db.query<UserRow>(
        'SELECT * FROM app_user WHERE lower(email) = $1 AND signup_pending AND disabled_at IS NULL',
        [normalizeEmail(email)],
      );
      if (rows[0]) await this.#sendVerification(rows[0]);
    });
  }

  /** Mot de passe oublié : lien seulement vers l'adresse vérifiée (ou en attente d'inscription). */
  forgotPassword(mode: Mode, identifier: string): void {
    this.#background('forgot', async () => {
      const user = await findByIdentifier(this.#options.db, mode, identifier);
      if (!user?.email || (user.email_verified_at === null && !user.signup_pending)) return;
      const email = user.email;
      const locale = localeOf(user.locale);
      await this.#deliver('reset-password', email, locale, async () => {
        const { token, code } = await issueToken(this.#options.db, this.#options.secret, user.id, 'reset_password', true, email);
        return { displayName: user.display_name, code: code ?? '', link: this.#link('/reinitialiser', token), expiresIn: expiresIn('reset_password', locale) };
      });
    });
  }
}
