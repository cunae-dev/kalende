import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { ApiError, forbidden, invalid, notFound } from '../problem.ts';
import { todayIn } from '../recurrence.ts';
import { householdOf } from '../users.ts';
import { postNotification, recordWebhookStatus, type WebhookOptions, type WebhookRow } from '../webhook/delivery.ts';
import { sealSecret } from '../webhook/secret.ts';
import { validateWebhookTarget } from '../webhook/transport.ts';
import { getHousehold } from './household.ts';

interface WebhookInput {
  url: string;
  active: boolean;
  events: { dueSoon: boolean; limitExceeded: boolean };
  secret?: string | null;
}

const input = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'active', 'events'],
  properties: {
    url: { type: 'string', minLength: 1, maxLength: 2048 },
    active: { type: 'boolean' },
    events: {
      type: 'object',
      additionalProperties: false,
      required: ['dueSoon', 'limitExceeded'],
      properties: { dueSoon: { type: 'boolean' }, limitExceeded: { type: 'boolean' } },
    },
    secret: { anyOf: [{ type: 'string', minLength: 1, maxLength: 512 }, { type: 'null' }] },
  },
} as const;

const toConfig = (row: WebhookRow) => ({
  url: row.url,
  active: row.active,
  events: { dueSoon: row.due_soon, limitExceeded: row.limit_exceeded },
  hasSecret: row.secret_ciphertext !== null,
  lastStatus: row.last_status,
});

const path = '/notifications/webhook';

export const webhookRoutes: FastifyPluginAsync<WebhookOptions & { demo: boolean }> = async (app, options) => {
  const { db } = app;
  const find = async (householdId: string) => {
    const { rows } = await db.query<WebhookRow>('SELECT * FROM notification_webhook WHERE household_id = $1', [householdId]);
    return rows[0];
  };

  app.addHook('preValidation', async (request) => {
    if (options.demo) throw new ApiError(403, 'demo_mode');
    if (request.session?.user.role !== 'admin') throw forbidden();
  });

  app.get(path, async (request) => {
    const row = await find(householdOf(request));
    return row ? toConfig(row) : null;
  });

  app.put<{ Body: WebhookInput }>(path, { schema: { body: input } }, async (request) => {
    const { body } = request;
    const householdId = householdOf(request);
    let url: string;
    try {
      url = await validateWebhookTarget(body.url, options.network.allowPrivate, options.network.resolve);
    } catch {
      throw invalid('url', 'URL HTTPS ou destination non autorisée', 'validation_failed', 'webhook_url');
    }
    let encrypted: Buffer | null = null;
    if (typeof body.secret === 'string') {
      if (!options.key) throw invalid('secret', 'KALENDE_SECRET non configurée', 'validation_failed', 'webhook_key_required');
      encrypted = sealSecret(options.key, householdId, body.secret);
    }
    const { rows } = await db.query<WebhookRow>(
      `INSERT INTO notification_webhook (household_id, url, active, due_soon, limit_exceeded, secret_ciphertext, revision)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (household_id) DO UPDATE SET url = $2, active = $3, due_soon = $4, limit_exceeded = $5,
         secret_ciphertext = CASE WHEN $8 THEN $6 ELSE notification_webhook.secret_ciphertext END,
         last_status = CASE WHEN notification_webhook.url = $2 THEN notification_webhook.last_status ELSE NULL END,
         (revision, last_scan_hour) = (
           SELECT CASE WHEN changed THEN $7 ELSE notification_webhook.revision END,
                  CASE WHEN changed THEN NULL ELSE notification_webhook.last_scan_hour END
           FROM (SELECT (notification_webhook.url, notification_webhook.active, notification_webhook.due_soon, notification_webhook.limit_exceeded)
                        IS DISTINCT FROM ($2, $3, $4, $5) AS changed) comparison
         ),
         updated_at = now()
       RETURNING *`,
      [householdId, url, body.active, body.events.dueSoon, body.events.limitExceeded, encrypted, randomUUID(), body.secret !== undefined],
    );
    return toConfig(rows[0] as WebhookRow);
  });

  app.delete(path, async (request, reply) => {
    await db.query('DELETE FROM notification_webhook WHERE household_id = $1', [householdOf(request)]);
    return reply.code(204).send();
  });

  app.post(`${path}/test`, async (request, reply) => {
    const householdId = householdOf(request);
    const config = await find(householdId);
    if (!config) throw notFound();
    const now = app.now();
    // Fenêtre glissante partagée entre admins et instances. Supprimer le webhook ne réinitialise pas le quota.
    const { rowCount } = await db.query(
      `INSERT INTO notification_webhook_test_limit AS quota (household_id, requests) VALUES ($1, ARRAY[$2::timestamptz])
       ON CONFLICT (household_id) DO UPDATE SET requests = ARRAY(
         SELECT t FROM unnest(quota.requests) AS t WHERE t > $2::timestamptz - interval '1 minute'
       ) || $2::timestamptz
       WHERE (SELECT count(*) FROM unnest(quota.requests) AS t WHERE t > $2::timestamptz - interval '1 minute') < 3`,
      [householdId, now],
    );
    if (!rowCount) {
      reply.header('Retry-After', '60');
      throw new ApiError(429, 'rate_limited');
    }
    const household = await getHousehold(db, householdId);
    const result = await postNotification(options, householdId, config, {
      event: 'test',
      version: options.version,
      household: { name: household.name },
      month: todayIn(household.timezone, now).slice(0, 7),
      due: [],
      sentAt: now.toISOString(),
    });
    await recordWebhookStatus(db, householdId, config.revision, app.now(), result);
    return result;
  });
};
