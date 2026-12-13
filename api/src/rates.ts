// Taux de change (#82) : récupérés par le serveur seul, gardés en base, conversion à la lecture.
// Montants en centimes entiers et taux entiers (×10^8) : aucun calcul de montant en flottant.
import type { Db } from './db.ts';
import { readBoundedBody, ResponseTooLarge } from './http-body.ts';

/** Frankfurter v2 (taux de référence, sans clé, hébergeable) ; base EUR. */
export const DEFAULT_RATES_URL = 'https://api.frankfurter.dev/v2/rates?base=EUR';
const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
const SCALE = 100_000_000;

export interface Rate {
  quote: string;
  rateE8: number;
  rateDate: string;
}

/** Taux connus, EUR compris (1). */
export type Rates = Map<string, { rateE8: number; rateDate: string | null }>;

/**
 * Lit KALENDE_RATES_URL : vide = Frankfurter public ; `off` = aucune conversion (seule la devise
 * du foyer est acceptée). Sinon une adresse http(s) d'un service au même format (Frankfurter v2).
 */
export function parseRatesUrl(value: string | undefined): string | null {
  const raw = (value ?? '').trim();
  if (raw === '') return DEFAULT_RATES_URL;
  if (raw === 'off') return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    url = new URL('invalid:');
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
    throw new Error(`KALENDE_RATES_URL=${raw} refusé : une adresse http(s) sans identifiants, ou off.`);
  }
  return url.href;
}

/** Devise ISO 4217 à 2 décimales, comme pour un foyer. Exclut cryptomonnaies et devises sans centimes. */
export function isCentCurrency(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code) || !Intl.supportedValuesOf('currency').includes(code)) return false;
  return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits === 2;
}

/** Réponse de Frankfurter v2 : [{ date, base, quote, rate }]. Les entrées inutilisables sont ignorées. */
export function parseRates(body: unknown): Rate[] {
  if (!Array.isArray(body)) throw new Error('réponse des taux : liste attendue');
  const rates = new Map<string, Rate>();
  for (const item of body) {
    if (typeof item !== 'object' || item === null) continue;
    const { date, base, quote, rate } = item as Record<string, unknown>;
    if (base !== 'EUR' || typeof quote !== 'string' || quote === 'EUR' || !isCentCurrency(quote)) continue;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (date.startsWith('0000-')) continue;
    const instant = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) continue;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) continue;
    const rateE8 = Math.round(rate * SCALE);
    if (rateE8 < 1 || !Number.isSafeInteger(rateE8)) continue;
    const known = rates.get(quote);
    if (!known || date > known.rateDate) rates.set(quote, { quote, rateE8, rateDate: date });
  }
  return [...rates.values()];
}

/** Télécharge les taux : adresse fixe, sans redirection, délai et taille bornés. */
export async function fetchRates(url: string, fetcher: typeof fetch = fetch): Promise<Rate[]> {
  const response = await fetcher(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`réponse des taux : HTTP ${response.status}`);
  let body: Buffer;
  try {
    body = await readBoundedBody(response, MAX_BYTES);
  } catch (error) {
    if (error instanceof ResponseTooLarge) throw new Error('réponse des taux trop grande', { cause: error });
    throw error;
  }
  return parseRates(JSON.parse(body.toString('utf8')));
}

/** Enregistre les taux ; un taux plus ancien que celui déjà connu est ignoré. Renvoie le nombre gardé. */
export async function saveRates(db: Db, rates: Rate[]): Promise<number> {
  if (rates.length === 0) return 0;
  const { rowCount } = await db.query(
    `INSERT INTO exchange_rate (quote, rate_e8, rate_date)
     SELECT * FROM unnest($1::text[], $2::bigint[], $3::date[])
     ON CONFLICT (quote) DO UPDATE
       SET rate_e8 = excluded.rate_e8, rate_date = excluded.rate_date, fetched_at = now()
       WHERE exchange_rate.rate_date <= excluded.rate_date`,
    [rates.map((r) => r.quote), rates.map((r) => r.rateE8), rates.map((r) => r.rateDate)],
  );
  return rowCount ?? 0;
}

export async function loadRates(db: Pick<Db, 'query'>): Promise<Rates> {
  const { rows } = await db.query<{ quote: string; rate_e8: number; rate_date: string }>(
    'SELECT quote, rate_e8, rate_date FROM exchange_rate',
  );
  const rates: Rates = new Map([['EUR', { rateE8: SCALE, rateDate: null }]]);
  for (const row of rows) rates.set(row.quote.trim(), { rateE8: row.rate_e8, rateDate: row.rate_date });
  return rates;
}

/** Peut-on convertir de `from` vers `to` ? */
export const convertible = (rates: Rates, from: string, to: string) => from === to || (rates.has(from) && rates.has(to));

/**
 * Montant converti, arrondi au centime le plus proche (demi vers le haut) ; null sans taux.
 * Calcul en entiers (BigInt) : cents × taux(to) / taux(from).
 */
export function convertCents(cents: number, from: string, to: string, rates: Rates): number | null {
  if (from === to) return cents;
  const source = rates.get(from);
  const target = rates.get(to);
  if (!source || !target) return null;
  const numerator = BigInt(cents) * BigInt(target.rateE8);
  const denominator = BigInt(source.rateE8);
  const sign = numerator < 0n ? -1n : 1n;
  const magnitude = (2n * (sign * numerator) + denominator) / (2n * denominator);
  return Number(sign * magnitude);
}

/** Date la plus ancienne des taux utilisés pour convertir from → to (null : pas de taux daté). */
export function rateDateOf(rates: Rates, from: string, to: string): string | null {
  if (from === to) return null;
  const dates = [rates.get(from)?.rateDate, rates.get(to)?.rateDate].filter((d): d is string => typeof d === 'string');
  return dates.sort((a, b) => a.localeCompare(b))[0] ?? null;
}

/** Mise à jour des taux, sans jamais faire échouer le serveur. */
export async function refreshRates(
  db: Db,
  url: string,
  log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  try {
    const kept = await saveRates(db, await fetchRates(url, fetcher));
    log.info({ kept }, 'taux de change mis à jour');
  } catch (error) {
    log.warn({ reason: (error as Error).message }, 'taux de change non mis à jour');
  }
}
