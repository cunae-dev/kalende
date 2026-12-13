import { isIP } from 'node:net';

/** Valeur de trustProxy de Fastify : false, ou adresses et réseaux des proxys de confiance. */
export type TrustProxy = false | string[];

/**
 * Lit TRUST_PROXY.
 * - vide, absente ou `false` : désactivée ; X-Forwarded-For est ignoré, l'adresse vue est celle
 *   de la connexion TCP.
 * - liste séparée par des virgules d'adresses IP ou de réseaux CIDR : proxys de confiance.
 *   L'adresse du client est la dernière de X-Forwarded-For qui n'est pas un de ces proxys.
 * Refusés au démarrage : `true` (tout le monde) et un nombre de sauts. Fastify 5 n'applique plus
 * le nombre de sauts, qui ne vérifie pas l'adresse du proxy et laisse un client choisir la sienne.
 */
export function parseTrustProxy(value: string | undefined): TrustProxy {
  const raw = (value ?? '').trim();
  if (raw === '' || raw === 'false') return false;
  if (raw === 'true' || /^\d+$/.test(raw)) {
    throw new Error(
      `TRUST_PROXY=${raw} refusé : indiquer les adresses ou réseaux des proxys (ex. 172.18.0.0/16), séparés par des virgules.`,
    );
  }
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const entry of entries) {
    const [address, prefix, extra] = entry.split('/');
    const family = isIP(address ?? '');
    const max = family === 4 ? 32 : 128;
    const prefixOk = prefix === undefined || (/^\d+$/.test(prefix) && Number(prefix) <= max);
    if (family === 0 || !prefixOk || extra !== undefined) {
      throw new Error(`TRUST_PROXY : « ${entry} » n'est ni une adresse IP ni un réseau CIDR.`);
    }
  }
  return entries;
}
