import type { FastifyPluginAsync } from 'fastify';
import type { Db } from '../db.ts';
import { transaction } from '../db.ts';
import { forbidden, invalid, notFound } from '../problem.ts';
import { todayIn, type Schedule as ScheduleData } from '../recurrence.ts';
import { AmountCents, Currency, IdParams, Name, Notes, OptionalDate, Schedule } from '../schemas.ts';
import { assertEntryCurrency } from './currencies.ts';
import { loadEntries, toEntryBase, type Entry } from '../entries.ts';
import { householdOf } from '../users.ts';
import { assertBelow, LIMITS } from '../limits.ts';
import { getHousehold } from './household.ts';

// Revenu : rattaché à un compte (userId) ou à un prénom sans compte (beneficiaryName), un seul des deux.
function toIncome(entry: Entry, today: string) {
  return {
    ...toEntryBase(entry, today),
    userId: entry.user_id,
    beneficiaryName: entry.beneficiary_name,
    incomeTypeId: entry.income_type_id as string,
  };
}

type IncomeFields = {
  name?: string;
  /** Devise du revenu (#82) ; défaut : celle du foyer. */
  currency?: string;
  userId?: string;
  beneficiaryName?: string;
  incomeTypeId?: string;
  endDate?: string | null;
  notes?: string | null;
  /** Marqué pro (#105). */
  professional?: boolean;
};

const incomeFields = {
  name: Name,
  currency: Currency,
  userId: { type: 'string', format: 'uuid' },
  beneficiaryName: Name,
  incomeTypeId: { type: 'string', format: 'uuid' },
  endDate: OptionalDate,
  notes: Notes,
  professional: { type: 'boolean' },
} as const;

// Compte ou type de revenu d'un autre foyer : comme inconnu.
async function assertIncomeReferences(db: Db, householdId: string, body: IncomeFields): Promise<void> {
  if (body.userId !== undefined) {
    const { rows } = await db.query('SELECT 1 FROM app_user WHERE id = $1 AND household_id = $2', [
      body.userId,
      householdId,
    ]);
    if (rows.length === 0) throw invalid('userId', 'compte inconnu', 'validation_failed', 'unknown_reference');
  }
  if (body.incomeTypeId !== undefined) {
    const { rows } = await db.query('SELECT 1 FROM income_type WHERE id = $1 AND household_id = $2', [
      body.incomeTypeId,
      householdId,
    ]);
    if (rows.length === 0) throw invalid('incomeTypeId', 'type de revenu inconnu', 'validation_failed', 'unknown_reference');
  }
}

export const incomeRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  const today = async (householdId: string) => todayIn((await getHousehold(db, householdId)).timezone, app.now());

  async function loadIncome(householdId: string, id: string): Promise<Entry> {
    const [entry] = await loadEntries(db, { householdId, direction: 'income', id });
    if (!entry) throw notFound();
    return entry;
  }

  app.get<{ Querystring: { status?: 'active' | 'ended' } }>(
    '/incomes',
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
      const list = (await loadEntries(db, { householdId, direction: 'income' })).map((entry) => toIncome(entry, day));
      const { status } = request.query;
      return status ? list.filter((income) => income.status === status) : list;
    },
  );

  app.post<{
    Body: IncomeFields & {
      name: string;
      incomeTypeId: string;
      billing: { amountCents: number; schedule: ScheduleData };
    };
  }>(
    '/incomes',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'incomeTypeId', 'billing'],
          oneOf: [{ required: ['userId'] }, { required: ['beneficiaryName'] }],
          properties: {
            ...incomeFields,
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
      await assertIncomeReferences(db, householdId, body);
      const { schedule, amountCents } = body.billing;
      const { id, timezone } = await transaction(db, async (client) => {
        const household = await getHousehold(client, householdId, true);
        const currency = body.currency ?? household.currency;
        await assertEntryCurrency(client, household.currency, currency, app.ratesEnabled);
        await assertBelow(client, 'entries', LIMITS.entries, 'SELECT count(*)::int AS n FROM recurring_entry WHERE household_id = $1', [householdId]);
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO recurring_entry
             (direction, name, currency, income_type_id, user_id, beneficiary_name, end_date, notes, professional, household_id)
           VALUES ('income', $1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [
            body.name,
            currency,
            body.incomeTypeId,
            body.userId ?? null,
            body.beneficiaryName ?? null,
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
        .send(toIncome(await loadIncome(householdId, id), todayIn(timezone, app.now())));
    },
  );

  app.get<{ Params: { id: string } }>('/incomes/:id', { schema: { params: IdParams } }, async (request) => {
    const householdId = householdOf(request);
    return toIncome(await loadIncome(householdId, request.params.id), await today(householdId));
  });

  // Modifiable par tous, y compris le revenu d'un autre.
  app.patch<{ Params: { id: string }; Body: IncomeFields }>(
    '/incomes/:id',
    {
      schema: {
        params: IdParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          not: { required: ['userId', 'beneficiaryName'] },
          properties: incomeFields,
        },
      },
    },
    async (request) => {
      const { id } = request.params;
      const body = request.body;
      const householdId = householdOf(request);
      const current = await loadIncome(householdId, id);
      await assertIncomeReferences(db, householdId, body);
      // Garder la devise d'une ligne existante même quand les nouvelles devises sont désactivées.
      const currency = app.ratesEnabled || body.currency !== current.currency ? body.currency : undefined;
      if (currency !== undefined) {
        await assertEntryCurrency(db, (await getHousehold(db, householdId)).currency, currency, app.ratesEnabled);
      }
      const values: unknown[] = [id];
      const sets: string[] = [];
      const set = (column: string, value: unknown) => {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      };
      if (body.name !== undefined) set('name', body.name);
      if (currency !== undefined) set('currency', currency);
      if (body.incomeTypeId !== undefined) set('income_type_id', body.incomeTypeId);
      // Fournir l'un des rattachements efface l'autre.
      if (body.userId !== undefined) {
        set('user_id', body.userId);
        set('beneficiary_name', null);
      }
      if (body.beneficiaryName !== undefined) {
        set('beneficiary_name', body.beneficiaryName);
        set('user_id', null);
      }
      if ('endDate' in body) set('end_date', body.endDate ?? null);
      if ('notes' in body) set('notes', body.notes ?? null);
      if (body.professional !== undefined) set('professional', body.professional);
      sets.push('updated_at = now()');
      values.push(householdId);
      await db.query(
        `UPDATE recurring_entry SET ${sets.join(', ')} WHERE id = $1 AND household_id = $${values.length}`,
        values,
      );
      return toIncome(await loadIncome(householdId, id), await today(householdId));
    },
  );

  app.delete<{ Params: { id: string } }>('/incomes/:id', { schema: { params: IdParams } }, async (request, reply) => {
    if (request.session?.user.role !== 'admin') throw forbidden();
    const { rowCount } = await db.query(
      "DELETE FROM recurring_entry WHERE id = $1 AND direction = 'income' AND household_id = $2",
      [request.params.id, householdOf(request)],
    );
    if (rowCount === 0) throw notFound();
    return reply.code(204).send();
  });
};
