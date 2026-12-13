import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

const TIMEOUT_MS = 5_000;
const MAX_RESPONSE_BYTES = 8 * 1024;
type Address = { address: string; family: number };
export type WebhookLookup = (hostname: string) => Promise<Address[]>;
const resolveAll: WebhookLookup = (host) => lookup(host, { all: true, order: 'ipv4first' });

function ranges(prefixes: [number[], number][], family: 'ipv4' | 'ipv6'): BlockList {
  const list = new BlockList();
  for (const [parts, bits] of prefixes) {
    // IPv4 en octets décimaux. IPv6 en groupes hexadécimaux, complétés par des zéros.
    const network = family === 'ipv4' ? parts.join('.') : parts.map((part) => part.toString(16)).join(':') + '::';
    list.addSubnet(network, bits, family);
  }
  return list;
}

const lan4 = ranges([
  [[10, 0, 0, 0], 8],
  [[172, 16, 0, 0], 12],
  [[192, 168, 0, 0], 16],
], 'ipv4');
const restricted4 = ranges([
  [[0, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10],
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16],
  [[192, 0, 0, 0], 24],
  [[192, 0, 2, 0], 24],
  [[192, 88, 99, 0], 24],
  [[198, 18, 0, 0], 15],
  [[198, 51, 100, 0], 24],
  [[203, 0, 113, 0], 24],
  [[224, 0, 0, 0], 3],
], 'ipv4');
const lan6 = ranges([[[0xfc00], 7]], 'ipv6');
const global6 = ranges([[[0x2000], 3]], 'ipv6');
const restricted6 = ranges([
  [[0x2001], 23],
  [[0x2001, 0x0db8], 32],
  [[0x2002], 16],
  [[0x3fff], 20],
], 'ipv6');

function allowed({ address, family }: Address, allowPrivate: boolean): boolean {
  if (isIP(address) !== family) return false;
  if (family === 4) return !restricted4.check(address) && (allowPrivate || !lan4.check(address));
  // Hors unicast global et ULA explicite, tout est refusé (dont IPv4 mappée et NAT64).
  if (lan6.check(address, 'ipv6')) return allowPrivate;
  return global6.check(address, 'ipv6') && !restricted6.check(address, 'ipv6');
}

export function parseWebhookUrl(value: string): URL {
  const authority = /^https:\/\/([^/?#]+)/i.exec(value)?.[1];
  if (!authority || authority.includes('@') || authority.includes('\\') || /\s/u.test(value)) {
    throw new Error('URL HTTPS absolue requise.');
  }
  const url = new URL(value);
  if (value.length > 2048 || url.href.length > 2048 || url.protocol !== 'https:' ||
      url.port || url.username || url.password || url.hash) {
    throw new Error('URL HTTPS sur le port 443 requise (sans identifiants ni fragment).');
  }
  return url;
}

function untilAborted<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((accept, reject) => {
    signal.throwIfAborted();
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(run).then(accept, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

async function resolveTarget(url: URL, allowPrivate: boolean, resolve: WebhookLookup, signal: AbortSignal) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await untilAborted(() => resolve(hostname), signal);
  if (!addresses.length || addresses.some((address) => !allowed(address, allowPrivate))) {
    throw new Error('Destination non autorisée.');
  }
  return addresses[0] as Address;
}

export async function validateWebhookTarget(value: string, allowPrivate: boolean, resolve = resolveAll): Promise<string> {
  const url = parseWebhookUrl(value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await resolveTarget(url, allowPrivate, resolve, controller.signal);
    return url.href;
  } finally {
    clearTimeout(timer);
  }
}

export interface WebhookPost {
  url: URL;
  address: Address;
  body: string;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export type WebhookSender = (post: WebhookPost) => Promise<number | null>;

// Transport HTTPS pour une adresse déjà validée par sendWebhook.
export const postHttps: WebhookSender = ({ url, address, body, headers, signal }) =>
  new Promise((accept, reject) => {
    const req = request(url, {
      method: 'POST',
      headers,
      signal,
      agent: false,
      // La socket utilise l'adresse validée. TLS garde l'hôte de l'URL pour le certificat.
      family: address.family,
      lookup: (_host, _options, callback) => callback(null, address.address, address.family),
    }, (response) => {
      let size = 0;
      response.on('error', reject);
      response.on('close', () => {
        if (!response.complete) reject(new Error('réponse HTTPS interrompue'));
      });
      response.on('readable', () => {
        const chunk = response.read(Math.min(response.readableLength, MAX_RESPONSE_BYTES - size)) as Buffer | null;
        size += chunk?.length ?? 0;
        if (size >= MAX_RESPONSE_BYTES) {
          accept(response.statusCode ?? null);
          response.destroy();
        }
      });
      response.on('end', () => accept(response.statusCode ?? null));
    });
    req.on('error', reject);
    req.end(body);
  });

export type WebhookEvent = 'dueSoon' | 'limitExceeded';
export interface WebhookPayload {
  event: WebhookEvent | 'test';
  version: string;
  household: { name: string };
  month: string;
  due: { name: string; date: string; amountCents: number; currency: string }[];
  totals?: { expenseCents: number; limitCents: number };
  sentAt: string;
}

export interface WebhookDelivery {
  ok: boolean;
  status: number | null;
  durationMs: number;
}

export interface WebhookNetwork {
  allowPrivate: boolean;
  resolve?: WebhookLookup;
  post?: WebhookSender;
}

export async function sendWebhook(
  network: WebhookNetwork,
  destination: string,
  payload: WebhookPayload,
  secret: string | null,
  deliveryId?: string,
): Promise<WebhookDelivery> {
  const start = performance.now();
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let status: number | null = null;
  try {
    const url = parseWebhookUrl(destination);
    const address = await resolveTarget(url, network.allowPrivate, network.resolve ?? resolveAll, signal);
    const body = JSON.stringify(payload);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(body)),
      'X-Kalende-Event': payload.event,
      'User-Agent': `Kalende/${payload.version}`,
    };
    if (deliveryId) headers['Idempotency-Key'] = deliveryId;
    if (secret !== null) {
      const t = Math.floor(Date.parse(payload.sentAt) / 1000);
      const signature = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
      headers['X-Kalende-Signature'] = `t=${t},v1=${signature}`;
    }
    status = await untilAborted(() => (network.post ?? postHttps)({ url, address, body, headers, signal }), signal);
  } catch {
    // Une erreur réseau ne renvoie ni l'URL, ni le secret, ni les détails du récepteur.
  } finally {
    clearTimeout(timer);
  }
  return { ok: status !== null && status >= 200 && status < 300, status, durationMs: Math.round(performance.now() - start) };
}
