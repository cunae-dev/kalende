import type { FastifyInstance } from 'fastify';

/**
 * Lit CORS_ORIGINS : origines autorisées à appeler l'API depuis un autre site, séparées par des
 * virgules (ex. `https://web.example.test,https://localhost:5173`). Vide : CORS désactivé.
 * `*` et toute valeur qui n'est pas une origine (schéma://hôte[:port], sans chemin) sont refusés.
 */
export function parseCorsOrigins(value: string | undefined): string[] {
  const entries = (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const entry of entries) {
    let valid: boolean;
    try {
      const url = new URL(entry);
      // Origine stricte : pas de chemin, de requête ni d'identifiants ; forme normalisée identique.
      const origin = `${url.protocol}//${url.host}`;
      valid = entry !== '*' && url.host !== '' && origin === entry;
    } catch {
      valid = false;
    }
    if (!valid) {
      throw new Error(
        `CORS_ORIGINS : « ${entry} » n'est pas une origine (ex. https://web.example.test, https://localhost:5173) ; * est refusé.`,
      );
    }
  }
  return entries;
}

const ALLOW_METHODS = 'GET, POST, PUT, PATCH, DELETE';
const ALLOW_HEADERS = 'Authorization, Content-Type, Accept';

/**
 * CORS sur /api/* seulement : l'origine reçue est renvoyée si elle est autorisée, sans
 * Allow-Credentials (l'API utilise un jeton Bearer, pas de cookie). Une origine non autorisée
 * ne reçoit aucun en-tête CORS ; le navigateur bloque alors la réponse.
 */
export function registerCors(app: FastifyInstance, origins: string[]): void {
  if (origins.length === 0) return;
  const allowed = new Set(origins);
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (path !== '/api' && !path.startsWith('/api/')) return;
    reply.header('Vary', 'Origin');
    const origin = request.headers.origin;
    if (!origin || !allowed.has(origin)) return;
    reply.header('Access-Control-Allow-Origin', origin);
    reply.header('Access-Control-Expose-Headers', 'Retry-After, X-Request-Id');
    // Vérification préalable du navigateur : réponse immédiate, sans jeton ni route.
    if (request.method === 'OPTIONS' && request.headers['access-control-request-method']) {
      return reply
        .code(204)
        .header('Access-Control-Allow-Methods', ALLOW_METHODS)
        .header('Access-Control-Allow-Headers', ALLOW_HEADERS)
        .header('Access-Control-Max-Age', '600')
        .send();
    }
  });
}
