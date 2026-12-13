import type { FastifyPluginAsync } from 'fastify';
import { dummyPasswordHash, hashPassword, needsRehash, verifyPassword } from '../auth.ts';
import { assertNotLocked, clearFailures, failureKey, recordFailure } from '../login-limit.ts';
import { openSession as openSessionFor, revokeAccess } from '../sessions.ts';
import { seedReferences } from '../defaults.ts';
import { transaction } from '../db.ts';
import { ApiError, invalid, unauthorized } from '../problem.ts';
import { assertCurrency, assertTimezone, Currency, Email, Name, Password } from '../schemas.ts';
import { findByIdentifier, normalizeEmail, type UserRow } from '../users.ts';
import { localeOf, LocaleSchema } from '../locale.ts';
import { demoCredentials } from '../demo.ts';

export type SignupOutcome = { kind: 'created' | 'pending' | 'exists'; user: UserRow };

export interface SessionOptions {
  version: string;
  /** KALENDE_SIGNUP=open : inscription ouverte. */
  signupOpen: boolean;
  loginRateLimit: { max: number; timeWindow: string | number };
  authenticatedLimit: { max: number; timeWindow: string | number };
  /** Bibliothèque d'icônes active (#81). */
  iconLibrary?: boolean;
  /** Démo (#65) : identifiants publics rendus par /meta. */
  demo?: boolean;
  /** Après une inscription (envoi des mails, #32). */
  onSignup?: (outcome: SignupOutcome) => Promise<void>;
}

export const sessionRoutes: FastifyPluginAsync<SessionOptions> = async (app, opts) => {
  const { db } = app;
  const rateLimit = opts.loginRateLimit;

  const signupOpen = opts.signupOpen && app.mode === 'multi';

  app.get('/meta', { config: { public: true } }, async () => ({
    name: 'kalende',
    version: opts.version,
    mode: app.mode,
    signupOpen,
    setupRequired: app.mode === 'standalone' && (await db.query('SELECT 1 FROM app_user LIMIT 1')).rows.length === 0,
    mailEnabled: app.mail !== null,
    iconLibrary: opts.iconLibrary ?? false,
    demo: opts.demo ? demoCredentials(app.mode) : null,
  }));

  // Inscription : 202 identique que l'adresse soit libre, en attente ou déjà validée (pas d'énumération).
  app.post<{
    Body: {
      email: string;
      password: string;
      displayName: string;
      householdName: string;
      currency: string;
      timezone: string;
      locale?: string;
    };
  }>(
    '/auth/signup',
    {
      config: { public: true, rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'password', 'displayName', 'householdName', 'currency', 'timezone'],
          properties: {
            email: Email,
            password: Password,
            displayName: Name,
            householdName: Name,
            currency: Currency,
            timezone: { type: 'string' },
            locale: LocaleSchema,
          },
        },
      },
    },
    async (request, reply) => {
      if (!signupOpen) throw new ApiError(403, 'signup_closed');
      const body = request.body;
      assertCurrency(body.currency);
      assertTimezone(body.timezone);
      const email = normalizeEmail(body.email);
      // Langue du compte (#83) : mails et listes préremplies ; null si non donnée.
      const locale = body.locale ?? null;
      // Empreinte calculée dans tous les cas : même durée de réponse.
      const passwordHash = await hashPassword(body.password);
      const outcome = await transaction(db, async (client) => {
        // Verrou par adresse : deux inscriptions simultanées ne créent pas deux comptes.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
        const { rows } = await client.query<UserRow>('SELECT * FROM app_user WHERE lower(email) = $1', [email]);
        const existing = rows[0];
        if (existing && !existing.signup_pending) {
          // Tout compte qui n'est pas une inscription en attente : ni créé ni modifié.
          return { kind: 'exists' as const, user: existing };
        }
        if (existing) {
          // Inscription en attente : remplacée par la nouvelle.
          await client.query(
            'UPDATE household SET name = $2, currency = $3, timezone = $4 WHERE id = $1',
            [existing.household_id, body.householdName, body.currency, body.timezone],
          );
          const updated = await client.query<UserRow>(
            `UPDATE app_user SET password_hash = $2, display_name = $3, email = $4, locale = $5, created_at = now()
             WHERE id = $1 RETURNING *`,
            [existing.id, passwordHash, body.displayName, body.email.trim(), locale],
          );
          await client.query('DELETE FROM email_token WHERE user_id = $1', [existing.id]);
          return { kind: 'pending' as const, user: updated.rows[0] as UserRow };
        }
        const household = await client.query<{ id: string }>(
          'INSERT INTO household (name, currency, timezone) VALUES ($1, $2, $3) RETURNING id',
          [body.householdName, body.currency, body.timezone],
        );
        const created = await client.query<UserRow>(
          `INSERT INTO app_user (household_id, email, display_name, password_hash, role, signup_pending, locale)
           VALUES ($1, $2, $3, $4, 'admin', true, $5) RETURNING *`,
          [(household.rows[0] as { id: string }).id, body.email.trim(), body.displayName, passwordHash, locale],
        );
        // Catégories et types de revenu usuels (#50) ; aucun moyen de paiement : le foyer les
        // choisit à la première connexion, pour ne pas hériter de cartes ou de comptes inutilisés.
        await seedReferences(client, (household.rows[0] as { id: string }).id, ['category', 'income_type'], localeOf(locale));
        return { kind: 'created' as const, user: created.rows[0] as UserRow };
      });
      await opts.onSignup?.(outcome);
      return reply.code(202).send({ status: 'accepted' });
    },
  );

  // Service : adresse mail. Chez soi : pseudo, ou adresse vérifiée si les mails sont configurés.
  // Même 401 et même durée pour tout refus.
  app.post<{ Body: { identifier: string; password: string } }>(
    '/auth/login',
    {
      config: { public: true, rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['identifier', 'password'],
          properties: { identifier: { type: 'string', maxLength: 254 }, password: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (request, reply) => {
      const { identifier, password } = request.body;
      const byEmail = app.mode === 'multi' || identifier.includes('@');
      const allowed = app.mode === 'multi' || !byEmail || app.mail !== null;
      const user = await findByIdentifier(db, app.mode, identifier);
      // Limite par compte (#75), en plus de celle par adresse IP.
      const key = failureKey(user, identifier);
      await assertNotLocked(db, key, (seconds) => reply.header('Retry-After', String(seconds)));
      const ok = await verifyPassword(password, user?.password_hash ?? (await dummyPasswordHash()));
      if (!user || !ok || !allowed) {
        await recordFailure(db, key);
        throw new ApiError(401, 'invalid_credentials');
      }
      await clearFailures(db, key);
      // Le calcul coûteux se fait avant le verrou. L'empreinte relue sous verrou doit toujours
      // correspondre à celle qui a servi au contrôle, y compris si on la met à niveau.
      const previousHash = user.password_hash;
      const updatedHash = previousHash && needsRehash(previousHash) ? await hashPassword(password) : null;
      const session = await transaction(db, async (client) => {
        const { rows: [current] } = await client.query<UserRow>(
          'SELECT * FROM app_user WHERE id = $1 AND disabled_at IS NULL FOR UPDATE', [user.id],
        );
        if (!current || current.password_hash !== previousHash ||
            (byEmail ? normalizeEmail(current.email ?? '') : current.username?.toLowerCase()) !== normalizeEmail(identifier)) {
          throw new ApiError(401, 'invalid_credentials');
        }
        // Mot de passe juste : seule une personne qui le connaît apprend que l'inscription attend.
        if (current.signup_pending) throw new ApiError(403, 'email_not_verified');
        if (byEmail && current.email_verified_at === null) throw new ApiError(401, 'invalid_credentials');
        if (updatedHash) await client.query('UPDATE app_user SET password_hash = $2 WHERE id = $1', [current.id, updatedHash]);
        return openSessionFor(client, current, app.mode);
      });
      return reply.code(201).send(session);
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    const session = request.session;
    if (!session) throw unauthorized();
    await db.query('DELETE FROM session WHERE id = $1', [session.id]);
    return reply.code(204).send();
  });

  // Mot de passe actuel faux : 422 sur currentPassword, la session reste ouverte (401 réservé à la session).
  app.put<{ Body: { currentPassword: string; newPassword: string } }>(
    '/auth/password',
    {
      config: { rateLimit: opts.authenticatedLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['currentPassword', 'newPassword'],
          properties: { currentPassword: { type: 'string', maxLength: 200 }, newPassword: Password },
        },
      },
    },
    async (request, reply) => {
      const session = request.session;
      if (!session) throw unauthorized();
      const { currentPassword, newPassword } = request.body;
      if (!(await verifyPassword(currentPassword, session.user.password_hash ?? (await dummyPasswordHash())))) {
        throw invalid('currentPassword', 'mot de passe actuel incorrect', 'invalid_current_password');
      }
      if (session.user.must_change_password && newPassword === currentPassword) {
        throw invalid('newPassword', 'différent du mot de passe provisoire', 'validation_failed', 'same_as_temporary_password');
      }
      const passwordHash = await hashPassword(newPassword);
      await transaction(db, async (client) => {
        await client.query('UPDATE app_user SET password_hash = $2, must_change_password = false WHERE id = $1', [
          session.user.id,
          passwordHash,
        ]);
        // Toutes les sessions du compte, y compris celle-ci : reconnexion avec le nouveau mot de passe.
        await revokeAccess(client, session.user.id);
      });
      return reply.code(204).send();
    },
  );
};
