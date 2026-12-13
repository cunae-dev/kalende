import type { FastifyPluginAsync } from 'fastify';
import { transaction, type Db } from '../db.ts';
import { loadCommitment, loadEntries, toCommitment } from '../entries.ts';
import { assertBelow, LIMITS } from '../limits.ts';
import { forbidden, invalid, notFound } from '../problem.ts';
import { todayIn, type Schedule as ScheduleData } from '../recurrence.ts';
import { AmountCents, Currency, IdParams, Name, Notes, OptionalDate, OptionalId, Schedule } from '../schemas.ts';
import { householdOf } from '../users.ts';
import { assertEntryCurrency } from './currencies.ts';
import { getHousehold } from './household.ts';

async function assertReferences(
  db: Db,
  householdId: string,
  body: { categoryId?: string | null; paymentMethodId?: string | null },
): Promise<void> {
  const checks = [
    ['categoryId', 'category', body.categoryId],
    ['paymentMethodId', 'payment_method', body.paymentMethodId],
  ] as const;
  for (const [field, table, id] of checks) {
    if (id === undefined || id === null) continue;
    // Référence d'un autre foyer : comme une référence inconnue.
    const { rows } = await db.query(`SELECT 1 FROM ${table} WHERE id = $1 AND household_id = $2`, [id, householdId]);
    if (rows.length === 0) throw invalid(field, 'référence inconnue', 'validation_failed', 'unknown_reference');
  }
}

type CommitmentFields = {
  name?: string;
  /** Devise de l'abonnement (#82) ; défaut : celle du foyer. */
  currency?: string;
  categoryId?: string | null;
  paymentMethodId?: string | null;
  endDate?: string | null;
  notes?: string | null;
  /** Marqué pro (#105). */
  professional?: boolean;
};

const commitmentFields = {
  name: Name,
  currency: Currency,
  categoryId: OptionalId,
  paymentMethodId: OptionalId,
  endDate: OptionalDate,
  notes: Notes,
  professional: { type: 'boolean' },
} as const;

export const commitmentRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  const today = async (householdId: string) => todayIn((await getHousehold(db, householdId)).timezone, app.now());

  app.get<{ Querystring: { status?: 'active' | 'ended' } }>(
    '/commitments',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { status: { enum: ['active', 'ended'] } },
        },
      },
    },
    async (request) => {
      const householdId = householdOf(request);
      const day = await today(householdId);
      const list = (await loadEntries(db, { householdId, direction: 'expense' })).map((entry) => toCommitment(entry, day));
      const { status } = request.query;
      return status ? list.filter((commitment) => commitment.status === status) : list;
    },
  );

  app.post<{
    Body: CommitmentFields & { name: string; billing: { amountCents: number; schedule: ScheduleData } };
  }>(
    '/commitments',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'billing'],
          properties: {
            ...commitmentFields,
            billing: {
              type: 'object',
              additionalProperties: false,
              required: ['amountCents', 'schedule'],
              properties: { amountCents: AmountCents, schedule: Schedule },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const householdId = householdOf(request);
      await assertReferences(db, householdId, body);
      const { schedule, amountCents } = body.billing;
      const { id, timezone } = await transaction(db, async (client) => {
        const household = await getHousehold(client, householdId, true);
        const currency = body.currency ?? household.currency;
        await assertEntryCurrency(client, household.currency, currency, app.ratesEnabled);
        await assertBelow(client, 'entries', LIMITS.entries, 'SELECT count(*)::int AS n FROM recurring_entry WHERE household_id = $1', [householdId]);
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO recurring_entry
             (direction, name, currency, category_id, payment_method_id, end_date, notes, professional, household_id)
           VALUES ('expense', $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [
            body.name,
            currency,
            body.categoryId ?? null,
            body.paymentMethodId ?? null,
            body.endDate ?? null,
            body.notes ?? null,
            body.professional ?? false,
            householdId,
          ],
        );
        const entryId = (rows[0] as { id: string }).id;
        // Première révision : effectiveFrom = anchorDate.
        await client.query(
          `INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date)
           VALUES ($1, $2, $3, $4, $5, $2)`,
          [entryId, schedule.anchorDate, amountCents, schedule.cycleUnit, schedule.cycleInterval],
        );
        return { id: entryId, timezone: household.timezone };
      });
      return reply
        .code(201)
        .send(toCommitment(await loadCommitment(db, householdId, id), todayIn(timezone, app.now())));
    },
  );

  app.get<{ Params: { id: string } }>('/commitments/:id', { schema: { params: IdParams } }, async (request) => {
    const householdId = householdOf(request);
    return toCommitment(await loadCommitment(db, householdId, request.params.id), await today(householdId));
  });

  app.patch<{ Params: { id: string }; Body: CommitmentFields }>(
    '/commitments/:id',
    {
      schema: {
        params: IdParams,
        body: { type: 'object', additionalProperties: false, minProperties: 1, properties: commitmentFields },
      },
    },
    async (request) => {
      const { id } = request.params;
      const body = request.body;
      const householdId = householdOf(request);
      const current = await loadCommitment(db, householdId, id);
      await assertReferences(db, householdId, body);
      // Garder la devise d'une ligne existante même quand les nouvelles devises sont désactivées.
      const currency = app.ratesEnabled || body.currency !== current.currency ? body.currency : undefined;
      if (currency !== undefined) {
        await assertEntryCurrency(db, (await getHousehold(db, householdId)).currency, currency, app.ratesEnabled);
      }
      const columns = {
        name: 'name',
        categoryId: 'category_id',
        paymentMethodId: 'payment_method_id',
        endDate: 'end_date',
        notes: 'notes',
        professional: 'professional',
      } as const;
      const sets: string[] = [];
      const values: unknown[] = [id];
      for (const [field, column] of Object.entries(columns)) {
        if (field in body) {
          values.push(body[field as keyof CommitmentFields] ?? null);
          sets.push(`${column} = $${values.length}`);
        }
      }
      if (currency !== undefined) {
        values.push(currency);
        sets.push(`currency = $${values.length}`);
      }
      sets.push('updated_at = now()');
      values.push(householdId);
      await db.query(
        `UPDATE recurring_entry SET ${sets.join(', ')} WHERE id = $1 AND household_id = $${values.length}`,
        values,
      );
      return toCommitment(await loadCommitment(db, householdId, id), await today(householdId));
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/commitments/:id',
    { schema: { params: IdParams } },
    async (request, reply) => {
      if (request.session?.user.role !== 'admin') throw forbidden();
      const { rowCount } = await db.query(
        "DELETE FROM recurring_entry WHERE id = $1 AND direction = 'expense' AND household_id = $2",
        [request.params.id, householdOf(request)],
      );
      if (rowCount === 0) throw notFound();
      return reply.code(204).send();
    },
  );
};
