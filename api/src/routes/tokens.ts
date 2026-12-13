// Jetons personnels (#67) : pour un script qui lit (ou écrit) les données du foyer avec l'API.
// Montrés une seule fois, gardés en empreinte, lecture seule ou lecture-écriture, expiration
// facultative, révocables. Ils se gèrent avec une session (jamais avec un jeton).
import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { transaction } from '../db.ts';
import { hashToken } from '../auth.ts';
import { assertBelow } from '../limits.ts';
import { ApiError, invalid, notFound, unauthorized } from '../problem.ts';
import { IdParams, Name } from '../schemas.ts';

/** Préfixe : un jeton personnel se reconnaît d'un coup d'œil (et d'un jeton de session). */
export const TOKEN_PREFIX = 'kal_';
export const MAX_TOKENS_PER_ACCOUNT = 20;

export const newApiToken = () => `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;

interface TokenRow {
  id: string;
  name: string;
  scope: 'read' | 'write';
  created_at: Date;
  expires_at: Date | null;
  last_used_at: Date | null;
}

const toToken = (row: TokenRow) => ({
  id: row.id,
  name: row.name,
  scope: row.scope,
  createdAt: row.created_at.toISOString(),
  expiresAt: row.expires_at?.toISOString() ?? null,
  lastUsedAt: row.last_used_at?.toISOString() ?? null,
});

export const tokenRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.get('/auth/tokens', async (request) => {
    if (!request.session) throw unauthorized();
    const { rows } = await db.query<TokenRow>(
      'SELECT id, name, scope, created_at, expires_at, last_used_at FROM api_token WHERE user_id = $1 ORDER BY created_at',
      [request.session.user.id],
    );
    return rows.map(toToken);
  });

  app.post<{ Body: { name: string; scope: 'read' | 'write'; expiresAt?: string | null } }>(
    '/auth/tokens',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'scope'],
          properties: {
            name: Name,
            scope: { enum: ['read', 'write'] },
            expiresAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
          },
        },
      },
    },
    async (request, reply) => {
      if (!request.session) throw unauthorized();
      const { name, scope, expiresAt } = request.body;
      if (expiresAt && Date.parse(expiresAt) <= app.now().getTime()) {
        throw invalid('expiresAt', 'date passée', 'validation_failed', 'in_the_past');
      }
      const userId = request.session.user.id;
      const token = newApiToken();
      const row = await transaction(db, async (client) => {
        await client.query('SELECT id FROM app_user WHERE id = $1 FOR UPDATE', [userId]);
        await assertBelow(client, 'tokens', MAX_TOKENS_PER_ACCOUNT, 'SELECT count(*)::int AS n FROM api_token WHERE user_id = $1', [userId]);
        const { rows } = await client.query<TokenRow>(
          `INSERT INTO api_token (user_id, name, token_hash, scope, expires_at) VALUES ($1, $2, $3, $4, $5)
           RETURNING id, name, scope, created_at, expires_at, last_used_at`,
          [userId, name, hashToken(token), scope, expiresAt ?? null],
        );
        return rows[0] as TokenRow;
      });
      // Le jeton en clair n'est rendu qu'ici, une seule fois.
      return reply.code(201).send({ ...toToken(row), token });
    },
  );

  app.delete<{ Params: { id: string } }>('/auth/tokens/:id', { schema: { params: IdParams } }, async (request, reply) => {
    if (!request.session) throw unauthorized();
    // Jeton d'un autre compte : comme inconnu.
    const { rowCount } = await db.query('DELETE FROM api_token WHERE id = $1 AND user_id = $2', [request.params.id, request.session.user.id]);
    if (rowCount === 0) throw notFound();
    return reply.code(204).send();
  });
};

/**
 * Ce qu'un jeton personnel ne fait jamais (#67) : gérer le compte ou les jetons, changer de mot de
 * passe, se déconnecter, gérer les membres. Sa lecture de GET /auth/me reste permise.
 */
export function assertTokenAllowed(method: string, route: string, scope: 'read' | 'write'): void {
  const read = method === 'GET' || method === 'HEAD';
  const account = route.startsWith('/api/v1/auth/') && !(read && route === '/api/v1/auth/me');
  const members = route.startsWith('/api/v1/users') && !read;
  if (account || members || route.startsWith('/api/v1/notifications/webhook')) throw new ApiError(403, 'token_forbidden');
  if (scope === 'read' && !read) throw new ApiError(403, 'token_read_only');
}
