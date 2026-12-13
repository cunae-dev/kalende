// Premier lancement chez soi (#59) : le compte admin et son foyer, protégés par un code.
import type { FastifyPluginAsync } from 'fastify';
import { hashPassword, safeEqual } from '../auth.ts';
import { transaction } from '../db.ts';
import { seedReferences } from '../defaults.ts';
import { ApiError } from '../problem.ts';
import { assertCurrency, assertTimezone, Currency, Email, Name, Password, Username } from '../schemas.ts';
import { normalizeSetupCode } from '../secrets.ts';
import { openSession } from '../sessions.ts';
import type { UserRow } from '../users.ts';
import { localeOf, LocaleSchema } from '../locale.ts';

export interface SetupOptions {
  /** Code attendu ; absent : aucun premier lancement n'est accepté. */
  setupCode: string | undefined;
  rateLimit: { max: number; timeWindow: string | number };
}

// Clé arbitraire : deux demandes simultanées ne créent pas deux installations.
const SETUP_LOCK = 4_217_000_002;
const unavailable = () => new ApiError(409, 'setup_unavailable');

export const setupRoutes: FastifyPluginAsync<SetupOptions> = async (app, opts) => {
  const { db } = app;

  app.post<{
    Body: {
      code: string;
      username: string;
      password: string;
      displayName: string;
      email?: string;
      householdName: string;
      currency: string;
      timezone: string;
      locale?: string;
    };
  }>(
    '/setup',
    {
      config: { public: true, rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['code', 'username', 'password', 'displayName', 'householdName', 'currency', 'timezone'],
          properties: {
            code: { type: 'string', maxLength: 200 },
            username: Username,
            password: Password,
            displayName: Name,
            email: Email,
            householdName: Name,
            currency: Currency,
            timezone: { type: 'string' },
            locale: LocaleSchema,
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const empty = async (client: Pick<typeof db, 'query'>) =>
        app.mode === 'standalone' && (await client.query('SELECT 1 FROM app_user LIMIT 1')).rows.length === 0;
      if (!(await empty(db))) throw unavailable();
      const expected = opts.setupCode;
      if (!expected || !safeEqual(normalizeSetupCode(body.code), normalizeSetupCode(expected))) {
        throw new ApiError(403, 'invalid_setup_code');
      }
      assertCurrency(body.currency);
      assertTimezone(body.timezone);
      const passwordHash = await hashPassword(body.password);
      const { user, session } = await transaction(db, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [SETUP_LOCK]);
        if (!(await empty(client))) throw unavailable();
        const household = await client.query<{ id: string }>(
          'INSERT INTO household (name, currency, timezone) VALUES ($1, $2, $3) RETURNING id',
          [body.householdName, body.currency, body.timezone],
        );
        const householdId = (household.rows[0] as { id: string }).id;
        const created = await client.query<UserRow>(
          `INSERT INTO app_user (household_id, username, email, display_name, password_hash, role, locale)
           VALUES ($1, $2, $3, $4, $5, 'admin', $6) RETURNING *`,
          [householdId, body.username, body.email ?? null, body.displayName, passwordHash, body.locale ?? null],
        );
        // Catégories et types de revenu usuels ; les moyens de paiement sont choisis au premier
        // login (#104), sans liste préremplie.
        await seedReferences(client, householdId, ['category', 'income_type'], localeOf(body.locale));
        const user = created.rows[0] as UserRow;
        return { user, session: await openSession(client, user, app.mode) };
      });
      // Mails réglés : le lien de confirmation part tout de suite. Sinon l'adresse reste non confirmée.
      if (user.email) app.mail?.confirmEmail(user.id);
      return reply.code(201).send(session);
    },
  );
};
