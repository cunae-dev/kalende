import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { dummyPasswordHash, verifyPassword } from '../auth.ts';
import { ApiError, forbidden, invalid } from '../problem.ts';
import { assertCurrency, assertTimezone, Currency, LimitCents, Name } from '../schemas.ts';
import { transaction, type Db } from '../db.ts';
import { lockActor } from '../sessions.ts';
import { householdOf } from '../users.ts';

export interface HouseholdRow {
  name: string;
  currency: string;
  timezone: string;
  monthly_limit_cents: number | null;
  /** Option pro/perso (#105) : active le marquage et les totaux séparés. */
  pro_enabled: boolean;
}

export async function getHousehold(db: Pick<Db, 'query'>, householdId: string, forUpdate = false): Promise<HouseholdRow> {
  const { rows } = await db.query<HouseholdRow>(
    forUpdate ? 'SELECT * FROM household WHERE id = $1 FOR UPDATE' : 'SELECT * FROM household WHERE id = $1',
    [householdId],
  );
  if (!rows[0]) throw new Error('espace de la session introuvable');
  return rows[0];
}

const toHousehold = (row: HouseholdRow) => ({
  name: row.name,
  currency: row.currency,
  timezone: row.timezone,
  monthlyLimitCents: row.monthly_limit_cents,
  proEnabled: row.pro_enabled,
});

interface HouseholdOptions {
  rateLimit: { max: number; timeWindow: string | number };
}

export const householdRoutes: FastifyPluginAsync<HouseholdOptions> = async (app, opts) => {
  const { db } = app;

  /** Admin : les façons d'ajouter un membre ici, pour que le web n'affiche que celles-là. */
  const withAccess = (request: FastifyRequest, row: HouseholdRow) => {
    if (request.session?.user.role !== 'admin') return toHousehold(row);
    const memberAccess = [
      ...(app.mode === 'standalone' ? ['temporary_password'] : []),
      ...(app.mail ? ['invitation'] : []),
    ];
    return { ...toHousehold(row), memberAccess };
  };

  app.get('/household', async (request) => withAccess(request, await getHousehold(db, householdOf(request))));

  // Purge des données financières (#112), admin seulement : abonnements, revenus, révisions,
  // icônes et listes du foyer. Le foyer, ses comptes et ses réglages restent.
  app.post<{ Body: { confirm: string; password: string } }>(
    '/household/purge',
    {
      config: { rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['confirm', 'password'],
          properties: {
            confirm: { type: 'string', maxLength: 100 },
            password: { type: 'string', maxLength: 200 },
          },
        },
      },
    },
    async (request, reply) => {
      if (request.session?.user.role !== 'admin') throw forbidden();
      // Un jeton d'API ne supprime pas les données du foyer.
      if (request.session.token) throw new ApiError(403, 'token_forbidden');
      const session = request.session;
      const verifiedHash = session.user.password_hash;
      const wrongPassword = () => invalid('password', 'mot de passe incorrect', 'invalid_password');
      if (!(await verifyPassword(request.body.password, verifiedHash ?? (await dummyPasswordHash())))) throw wrongPassword();
      const householdId = householdOf(request);
      await transaction(db, async (client) => {
        // Une fois l'espace verrouillé : toujours connecté, dans cet espace, admin, même mot de
        // passe ; puis la confirmation est comparée au nom actuel.
        const { actor } = await lockActor(client, session);
        if (actor.role !== 'admin') throw forbidden();
        if (actor.password_hash !== verifiedHash) throw wrongPassword();
        const name = (await getHousehold(client, householdId)).name.normalize('NFC').trim();
        if (!name || request.body.confirm.normalize('NFC').trim() !== name) {
          throw invalid('confirm', 'nom de l’espace attendu', 'validation_failed', 'confirmation_mismatch');
        }
        // Les engagements d'abord : leurs références sont en RESTRICT, leurs révisions et icônes
        // partent en cascade.
        await client.query('DELETE FROM recurring_entry WHERE household_id = $1', [householdId]);
        await client.query('DELETE FROM category WHERE household_id = $1', [householdId]);
        await client.query('DELETE FROM payment_method WHERE household_id = $1', [householdId]);
        await client.query('DELETE FROM income_type WHERE household_id = $1', [householdId]);
        // Ne pas diffuser après la purge les anciennes données qui attendent encore un envoi.
        await client.query('DELETE FROM notification_sent WHERE household_id = $1 AND next_at IS NOT NULL', [householdId]);
      });
      return reply.code(204).send();
    },
  );

  app.patch<{
    Body: { name?: string; currency?: string; timezone?: string; monthlyLimitCents?: number | null; proEnabled?: boolean };
  }>(
    '/household',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            name: Name,
            currency: Currency,
            timezone: { type: 'string' },
            monthlyLimitCents: LimitCents,
            proEnabled: { type: 'boolean' },
          },
        },
      },
    },
    async (request) => {
      if (request.session?.user.role !== 'admin') throw forbidden();
      const body = request.body;
      const householdId = householdOf(request);
      if (body.timezone !== undefined) assertTimezone(body.timezone);
      const updated = await transaction(db, async (client) => {
        const current = await getHousehold(client, householdId, true);
        if (body.currency !== undefined && body.currency !== current.currency) {
          assertCurrency(body.currency);
          // Devise figée dès qu'un engagement existe.
          const { rows } = await client.query('SELECT 1 FROM recurring_entry WHERE household_id = $1 LIMIT 1', [householdId]);
          if (rows.length > 0) throw new ApiError(409, 'currency_locked');
        }
        const { rows } = await client.query<HouseholdRow>(
          `UPDATE household SET
             name = COALESCE($1, name),
             currency = COALESCE($2, currency),
             timezone = COALESCE($3, timezone),
             monthly_limit_cents = CASE WHEN $4 THEN $5::bigint ELSE monthly_limit_cents END,
             pro_enabled = COALESCE($6, pro_enabled)
           WHERE id = $7 RETURNING *`,
          [
            body.name ?? null,
            body.currency ?? null,
            body.timezone ?? null,
            'monthlyLimitCents' in body,
            body.monthlyLimitCents ?? null,
            body.proEnabled ?? null,
            householdId,
          ],
        );
        return rows[0] as HouseholdRow;
      });
      return withAccess(request, updated);
    },
  );
};
