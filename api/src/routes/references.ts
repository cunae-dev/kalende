import type { FastifyPluginAsync } from 'fastify';
import { ApiError, notFound } from '../problem.ts';
import { transaction } from '../db.ts';
import { getHousehold } from './household.ts';
import { Name } from '../schemas.ts';
import { householdOf } from '../users.ts';
import { assertBelow, LIMITS } from '../limits.ts';

// Catégories, moyens de paiement, types de revenu : même forme { id, name }, gérés par tous.
const TABLES = {
  categories: 'category',
  'payment-methods': 'payment_method',
  'income-types': 'income_type',
} as const;
type Kind = keyof typeof TABLES;

const KindParams = {
  type: 'object',
  required: ['kind'],
  properties: { kind: { enum: Object.keys(TABLES) } },
} as const;
const KindIdParams = {
  type: 'object',
  required: ['kind', 'id'],
  properties: { kind: { enum: Object.keys(TABLES) }, id: { type: 'string', format: 'uuid' } },
} as const;
const ReferenceBody = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: { name: Name },
} as const;

const pgCode = (error: unknown) => (error as { code?: string }).code;

function mapError(error: unknown): never {
  if (pgCode(error) === '23505') throw new ApiError(409, 'name_taken');
  // 23001 : ON DELETE RESTRICT ; 23503 : clé étrangère.
  if (pgCode(error) === '23001' || pgCode(error) === '23503') throw new ApiError(409, 'in_use');
  throw error;
}

export const referenceRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.get<{ Params: { kind: Kind } }>('/references/:kind', { schema: { params: KindParams } }, async (request) => {
    const { rows } = await db.query(
      `SELECT id, name FROM ${TABLES[request.params.kind]} WHERE household_id = $1 ORDER BY lower(name)`,
      [householdOf(request)],
    );
    return rows;
  });

  app.post<{ Params: { kind: Kind }; Body: { name: string } }>(
    '/references/:kind',
    { schema: { params: KindParams, body: ReferenceBody } },
    async (request, reply) => {
      const table = TABLES[request.params.kind];
      const householdId = householdOf(request);
      try {
        const row = await transaction(db, async (client) => {
          await getHousehold(client, householdId, true);
          await assertBelow(client, request.params.kind, LIMITS.references,
            `SELECT count(*)::int AS n FROM ${table} WHERE household_id = $1`, [householdId]);
          const { rows } = await client.query(
            `INSERT INTO ${table} (name, household_id) VALUES ($1, $2) RETURNING id, name`,
            [request.body.name, householdId],
          );
          return rows[0];
        });
        return reply.code(201).send(row);
      } catch (error) {
        return mapError(error);
      }
    },
  );

  app.patch<{ Params: { kind: Kind; id: string }; Body: { name: string } }>(
    '/references/:kind/:id',
    { schema: { params: KindIdParams, body: ReferenceBody } },
    async (request) => {
      try {
        const { rows } = await db.query(
          `UPDATE ${TABLES[request.params.kind]} SET name = $2 WHERE id = $1 AND household_id = $3 RETURNING id, name`,
          [request.params.id, request.body.name, householdOf(request)],
        );
        if (!rows[0]) throw notFound();
        return rows[0];
      } catch (error) {
        return mapError(error);
      }
    },
  );

  // Suppression refusée tant qu'un engagement ou un revenu l'utilise (409 in_use).
  app.delete<{ Params: { kind: Kind; id: string } }>(
    '/references/:kind/:id',
    { schema: { params: KindIdParams } },
    async (request, reply) => {
      try {
        const { rowCount } = await db.query(
          `DELETE FROM ${TABLES[request.params.kind]} WHERE id = $1 AND household_id = $2`,
          [request.params.id, householdOf(request)],
        );
        if (rowCount === 0) throw notFound();
        return reply.code(204).send();
      } catch (error) {
        return mapError(error);
      }
    },
  );
};
