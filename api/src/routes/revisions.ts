import type { FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import { transaction } from '../db.ts';
import { REVISION_COLUMNS, toRevision, type RevisionRow } from '../entries.ts';
import { LIMITS, limitReached } from '../limits.ts';
import { ApiError, forbidden, invalid, notFound } from '../problem.ts';
import type { Schedule as ScheduleData } from '../recurrence.ts';
import { AmountCents, IdParams, Schedule } from '../schemas.ts';
import { householdOf, uniqueViolation } from '../users.ts';

const Params = {
  type: 'object',
  required: ['id', 'revisionId'],
  properties: { id: { type: 'string', format: 'uuid' }, revisionId: { type: 'string', format: 'uuid' } },
} as const;

export const revisionRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  async function lockEntry(client: PoolClient, householdId: string, id: string) {
    const { rowCount } = await client.query(
      'SELECT 1 FROM recurring_entry WHERE id = $1 AND household_id = $2 FOR UPDATE',
      [id, householdId],
    );
    if (!rowCount) throw notFound();
  }

  /** Révisions de l'engagement, triées, sous verrou de l'engagement ; 404 si l'un manque. */
  async function lockRevisions(
    client: PoolClient,
    householdId: string,
    id: string,
    revisionId: string,
  ) {
    await lockEntry(client, householdId, id);
    const { rows } = await client.query<RevisionRow>(
      `SELECT ${REVISION_COLUMNS} FROM revision WHERE entry_id = $1 ORDER BY effective_from`,
      [id],
    );
    const index = rows.findIndex((row) => row.id === revisionId);
    if (index === -1) throw notFound();
    return { rows, index };
  }

  // Nouveau prix, avec ou sans nouvelle périodicité, à partir d'une date.
  app.post<{
    Params: { id: string };
    Body: { effectiveFrom: string; amountCents: number; schedule?: ScheduleData | null };
  }>(
    '/entries/:id/revisions',
    {
      schema: {
        params: IdParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['effectiveFrom', 'amountCents'],
          properties: {
            effectiveFrom: { type: 'string', format: 'date' },
            amountCents: AmountCents,
            schedule: { anyOf: [Schedule, { type: 'null' }] },
          },
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { effectiveFrom, amountCents } = request.body;
      const schedule = request.body.schedule ?? null;
      const householdId = householdOf(request);
      const revision = await transaction(db, async (client) => {
        await lockEntry(client, householdId, id);
        const { rows: revisions } = await client.query<{ effective_from: string }>(
          'SELECT effective_from FROM revision WHERE entry_id = $1 ORDER BY effective_from',
          [id],
        );
        const first = revisions[0];
        if (!first) throw new Error('première révision introuvable');
        if (effectiveFrom < first.effective_from) {
          throw invalid('effectiveFrom', 'antérieure à la première révision', 'before_first_revision');
        }
        if (schedule && schedule.anchorDate < effectiveFrom) {
          throw invalid('schedule.anchorDate', 'antérieure à effectiveFrom', 'anchor_before_effective');
        }
        if (revisions.length >= LIMITS.revisions) throw limitReached('revisions', LIMITS.revisions);
        const { rows } = await client.query<RevisionRow>(
          `INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${REVISION_COLUMNS}`,
          [id, effectiveFrom, amountCents, schedule?.cycleUnit ?? null, schedule?.cycleInterval ?? null, schedule?.anchorDate ?? null],
        );
        await client.query('UPDATE recurring_entry SET updated_at = now() WHERE id = $1', [id]);
        return toRevision(rows[0] as RevisionRow);
      }).catch((error: unknown) => {
        if (uniqueViolation(error) !== null) throw new ApiError(409, 'duplicate_effective_date');
        throw error;
      });
      return reply.code(201).send(revision);
    },
  );

  app.put<{
    Params: { id: string; revisionId: string };
    Body: { effectiveFrom: string; amountCents: number; schedule?: ScheduleData | null };
  }>(
    '/entries/:id/revisions/:revisionId',
    {
      schema: {
        params: Params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['effectiveFrom', 'amountCents'],
          properties: {
            effectiveFrom: { type: 'string', format: 'date' },
            amountCents: AmountCents,
            schedule: { anyOf: [Schedule, { type: 'null' }] },
          },
        },
      },
    },
    async (request) => {
      const { id, revisionId } = request.params;
      const { effectiveFrom, amountCents } = request.body;
      // Périodicité omise : celle de la révision précédente reste en vigueur.
      const schedule = request.body.schedule ?? null;
      const row = await transaction(db, async (client) => {
        const { rows, index } = await lockRevisions(client, householdOf(request), id, revisionId);
        const first = rows[0] as RevisionRow;
        if (index === 0) {
          if (!schedule) throw invalid('schedule', 'obligatoire sur la première révision', 'schedule_required');
          if (schedule.anchorDate !== effectiveFrom) {
            throw invalid('effectiveFrom', 'doit être égale à schedule.anchorDate', 'invalid_first_revision');
          }
          const second = rows[1];
          if (second && effectiveFrom >= second.effective_from) {
            throw invalid('effectiveFrom', 'ne peut pas passer après la deuxième révision', 'invalid_first_revision');
          }
        } else {
          if (effectiveFrom < first.effective_from) {
            throw invalid('effectiveFrom', 'antérieure à la première révision', 'before_first_revision');
          }
          if (schedule && schedule.anchorDate < effectiveFrom) {
            throw invalid('schedule.anchorDate', 'antérieure à effectiveFrom', 'anchor_before_effective');
          }
        }
        try {
          const updated = await client.query<RevisionRow>(
            `UPDATE revision SET effective_from = $2, amount_cents = $3,
               cycle_unit = $4, cycle_interval = $5, anchor_date = $6
             WHERE id = $1 RETURNING ${REVISION_COLUMNS}`,
            [revisionId, effectiveFrom, amountCents, schedule?.cycleUnit ?? null, schedule?.cycleInterval ?? null, schedule?.anchorDate ?? null],
          );
          await client.query('UPDATE recurring_entry SET updated_at = now() WHERE id = $1', [id]);
          return updated.rows[0] as RevisionRow;
        } catch (error) {
          if (uniqueViolation(error) !== null) throw new ApiError(409, 'duplicate_effective_date');
          throw error;
        }
      });
      return toRevision(row);
    },
  );

  // Admin seul ; la première révision ne se supprime pas (409 first_revision).
  app.delete<{ Params: { id: string; revisionId: string } }>(
    '/entries/:id/revisions/:revisionId',
    { schema: { params: Params } },
    async (request, reply) => {
      if (request.session?.user.role !== 'admin') throw forbidden();
      const { id, revisionId } = request.params;
      await transaction(db, async (client) => {
        const { index } = await lockRevisions(client, householdOf(request), id, revisionId);
        if (index === 0) throw new ApiError(409, 'first_revision');
        await client.query('DELETE FROM revision WHERE id = $1', [revisionId]);
        await client.query('UPDATE recurring_entry SET updated_at = now() WHERE id = $1', [id]);
      });
      return reply.code(204).send();
    },
  );
};
