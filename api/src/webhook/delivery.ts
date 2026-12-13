import { transaction, type Db } from '../db.ts';
import { loadEntries, type Entry } from '../entries.ts';
import { convertCents, loadRates, type Rates } from '../rates.ts';
import { monthBounds, occurrencesBetween, todayIn } from '../recurrence.ts';
import { openSecret } from './secret.ts';
import { sendWebhook, type WebhookDelivery, type WebhookEvent, type WebhookNetwork, type WebhookPayload } from './transport.ts';

export interface WebhookOptions {
  network: WebhookNetwork;
  key: Buffer | null;
  version: string;
}

export interface WebhookRow {
  revision: string;
  url: string;
  active: boolean;
  due_soon: boolean;
  limit_exceeded: boolean;
  secret_ciphertext: Buffer | null;
  last_status: { at: string; ok: boolean; code: number | null } | null;
}

interface Candidate extends WebhookRow {
  household_id: string;
  name: string;
  currency: string;
  timezone: string;
  monthly_limit_cents: number | null;
  pro_enabled: boolean;
  local_hour: number;
  scan_hour: string;
}

export async function postNotification(
  options: WebhookOptions,
  householdId: string,
  config: WebhookRow,
  payload: WebhookPayload,
  deliveryId?: string,
): Promise<WebhookDelivery> {
  let secret: string | null;
  try {
    secret = openSecret(options.key, householdId, config.secret_ciphertext);
  } catch {
    // Une clé absente ou changée ne doit jamais provoquer un envoi non signé.
    return { ok: false, status: null, durationMs: 0 };
  }
  return sendWebhook(options.network, config.url, payload, secret, deliveryId);
}

export async function recordWebhookStatus(
  db: Pick<Db, 'query'>,
  householdId: string,
  revision: string,
  at: Date,
  result: WebhookDelivery,
): Promise<void> {
  await db.query(
    `UPDATE notification_webhook SET last_status = $3
     WHERE household_id = $1 AND revision = $2
       AND (last_status IS NULL OR (last_status->>'at')::timestamptz <= $4)`,
    [householdId, revision, { at: at.toISOString(), ok: result.ok, code: result.status }, at],
  );
}

function dueEntries(entries: Entry[], currency: string, rates: Rates, today: string): WebhookPayload['due'] {
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 3);
  const last = end.toISOString().slice(0, 10);
  return entries.flatMap((entry) => occurrencesBetween(entry.revisions, entry.end_date, today, last).flatMap((due) => {
    const amountCents = convertCents(due.amountCents, entry.currency.trim(), currency, rates);
    return amountCents === null ? [] : [{ name: entry.name, date: due.date, amountCents, currency }];
  })).sort((a, b) => a.date.localeCompare(b.date));
}

function monthlyExpense(entries: Entry[], currency: string, rates: Rates, month: string): number {
  const [first, last] = monthBounds(month);
  return entries.reduce((sum, entry) => {
    for (const due of occurrencesBetween(entry.revisions, entry.end_date, first, last)) {
      sum += convertCents(due.amountCents, entry.currency.trim(), currency, rates) ?? 0;
    }
    return sum;
  }, 0);
}

/** Chaque foyer est évalué une fois par heure civile, y compris les fuseaux décalés de 30/45 min. */
export async function scanWebhooks(db: Db, now: Date, version: string): Promise<void> {
  const { rows } = await db.query<Candidate>(
    `SELECT w.*, h.name, h.currency, h.timezone, h.monthly_limit_cents, h.pro_enabled,
            extract(hour FROM c.local_hour)::int AS local_hour, c.local_hour::text AS scan_hour
     FROM notification_webhook w JOIN household h ON h.id = w.household_id
     CROSS JOIN LATERAL (
       SELECT date_trunc('hour', CASE
         -- Les décalages Intl (+HH, +HHMM, +HH:MM) sont des intervalles signés.
         -- Comme noms de fuseau texte, PostgreSQL appliquerait les signes POSIX inverses.
         WHEN left(h.timezone, 1) IN ('+', '-', '−') THEN
           $1::timestamptz AT TIME ZONE make_interval(mins =>
             (CASE left(h.timezone, 1) WHEN '+' THEN 1 ELSE -1 END) *
             (substring(h.timezone, 2, 2)::int * 60 + coalesce(nullif(replace(substring(h.timezone, 4), ':', ''), '')::int, 0)))
         ELSE $1::timestamptz AT TIME ZONE h.timezone
       END) AS local_hour
     ) c
     WHERE w.active AND (w.last_scan_hour IS NULL OR w.last_scan_hour < c.local_hour) AND (
       (w.due_soon AND extract(hour FROM c.local_hour) = 9)
       OR (w.limit_exceeded AND h.monthly_limit_cents IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM notification_sent s WHERE s.household_id = w.household_id
           AND s.event = 'limitExceeded' AND s.period = date_trunc('month', c.local_hour)::date
       ))
     )`,
    [now],
  );
  if (rows.length === 0) return;
  const rates = await loadRates(db);
  for (const config of rows) {
    await transaction(db, async (client) => {
      // Même verrou que la purge financière, avant de lire les engagements et de créer les envois.
      const { rowCount } = await client.query(
        `WITH locked_household AS (SELECT id FROM household WHERE id = $1 FOR UPDATE)
         UPDATE notification_webhook SET last_scan_hour = $3
         FROM locked_household
         WHERE household_id = locked_household.id AND revision = $2 AND active
           AND (last_scan_hour IS NULL OR last_scan_hour < $3)`,
        [config.household_id, config.revision, config.scan_hour],
      );
      if (!rowCount) return;

      const today = todayIn(config.timezone, now);
      const month = today.slice(0, 7);
      const currency = config.currency.trim();
      const entries = await loadEntries(client, { householdId: config.household_id, direction: 'expense' });
      const base = { version, household: { name: config.name }, month, sentAt: now.toISOString() };
      const queue = (event: WebhookEvent, period: string, payload: WebhookPayload) => client.query(
        `INSERT INTO notification_sent (household_id, event, period, webhook_revision, payload, next_at)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (household_id, event, period) DO NOTHING`,
        [config.household_id, event, period, config.revision, payload, now],
      );
      if (config.due_soon && config.local_hour === 9) {
        const due = dueEntries(entries, currency, rates, today);
        if (due.length) await queue('dueSoon', today, { ...base, event: 'dueSoon', due });
      }
      if (config.limit_exceeded && config.monthly_limit_cents !== null) {
        const counted = config.pro_enabled ? entries.filter((entry) => !entry.professional) : entries;
        const expenseCents = monthlyExpense(counted, currency, rates, month);
        if (expenseCents > config.monthly_limit_cents) {
          const totals = { expenseCents, limitCents: config.monthly_limit_cents };
          await queue('limitExceeded', `${month}-01`, { ...base, event: 'limitExceeded', due: [], totals });
        }
      }
    });
  }
}

interface PendingRow {
  id: string;
  household_id: string;
  webhook_revision: string;
  payload: WebhookPayload;
  attempts: number;
  first_attempt_at: Date;
}

const RETRY_DELAY_MINUTES = [5, 30];

/** Réserve chaque tentative pour 1 minute. Aucune connexion DB gardée pendant l'appel HTTPS. */
export async function deliverWebhooks(db: Db, now: Date, options: WebhookOptions): Promise<void> {
  await db.query(
    `UPDATE notification_sent s SET next_at = NULL, payload = NULL, ok = false
     WHERE s.next_at <= $1 AND (
       s.attempts = 3 OR NOT EXISTS (
         SELECT 1 FROM notification_webhook w WHERE w.household_id = s.household_id
           AND w.revision = s.webhook_revision AND w.active
       )
     )`, [now],
  );

  const { rows } = await db.query<PendingRow>(
    `WITH pending AS (
       SELECT id FROM notification_sent WHERE next_at <= $1 AND attempts < 3
       ORDER BY next_at, id LIMIT 10 FOR UPDATE SKIP LOCKED
     )
     UPDATE notification_sent s
     SET first_attempt_at = coalesce(s.first_attempt_at, $1),
         next_at = CASE s.attempts
           WHEN 0 THEN $1::timestamptz + interval '5 minutes'
           WHEN 1 THEN greatest(s.first_attempt_at + interval '30 minutes', $1::timestamptz + interval '1 minute')
           ELSE $1::timestamptz + interval '1 minute'
         END,
         attempts = s.attempts + 1
     FROM pending WHERE s.id = pending.id
     RETURNING s.id, s.household_id, s.webhook_revision, s.payload, s.attempts, s.first_attempt_at`, [now],
  );

  await Promise.all(rows.map(async (row) => {
    const { rows: configs } = await db.query<WebhookRow>(
      `SELECT w.* FROM notification_webhook w JOIN notification_sent s ON s.household_id = w.household_id
       WHERE w.household_id = $1 AND w.revision = $2 AND w.active
         AND s.id = $3 AND s.attempts = $4 AND s.next_at IS NOT NULL`,
      [row.household_id, row.webhook_revision, row.id, row.attempts],
    );
    const config = configs[0];
    const payload = { ...row.payload, sentAt: now.toISOString() };
    const result = config ? await postNotification(options, row.household_id, config, payload, row.id) : null;
    const delay = RETRY_DELAY_MINUTES[row.attempts - 1];
    // Si la tâche reprend tard, laisse tout de même un délai entre deux appels.
    const next = result && !result.ok && delay !== undefined
      ? new Date(Math.max(row.first_attempt_at.valueOf() + delay * 60_000, now.valueOf() + 60_000))
      : null;

    await transaction(db, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE notification_sent
         SET next_at = $3, payload = CASE WHEN $3::timestamptz IS NULL THEN NULL ELSE payload END, ok = $4
         WHERE id = $1 AND attempts = $2 AND next_at IS NOT NULL`,
        [row.id, row.attempts, next, next === null ? result?.ok ?? false : null],
      );
      if (rowCount && result) await recordWebhookStatus(client, row.household_id, row.webhook_revision, now, result);
    });
  }));
}
