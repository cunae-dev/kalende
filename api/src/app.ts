import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import { hashToken } from './auth.ts';
import type { Db } from './db.ts';
import type { TrustProxy } from './trust-proxy.ts';
import { DEFAULT_ICON_MAX_BYTES } from './icons.ts';
import { IconPreviews } from './icon-library.ts';
import { errorLogFields } from './log-level.ts';
import { API_RATE_LIMIT } from './limits.ts';
import { registerCors } from './cors.ts';
import { ApiError, sendProblem, unauthorized } from './problem.ts';
import type { Mode } from './mode.ts';
import { accountRoutes } from './routes/account.ts';
import { setupRoutes } from './routes/setup.ts';
import { commitmentRoutes } from './routes/commitments.ts';
import { currencyRoutes } from './routes/currencies.ts';
import { assertTokenAllowed, TOKEN_PREFIX, tokenRoutes } from './routes/tokens.ts';
import { exportRoutes } from './routes/export.ts';
import { householdRoutes } from './routes/household.ts';
import { iconRoutes } from './routes/icons.ts';
import { incomeRoutes } from './routes/incomes.ts';
import { occurrenceRoutes } from './routes/occurrences.ts';
import { referenceRoutes } from './routes/references.ts';
import { revisionRoutes } from './routes/revisions.ts';
import { sessionRoutes, type SessionOptions } from './routes/session.ts';
import { statsRoutes } from './routes/stats.ts';
import { webhookRoutes } from './routes/webhook.ts';
import { webhookKey } from './webhook/secret.ts';
import type { WebhookNetwork } from './webhook/transport.ts';
import { userRoutes, type UserRouteOptions } from './routes/users.ts';
import { verifyRoutes } from './routes/verify.ts';
import { passwordRoutes } from './routes/password.ts';
import { joinRoutes } from './routes/join.ts';
import type { MailService } from './mail/service.ts';
import type { UserRow } from './users.ts';

export interface AppOptions {
  db: Db;
  /** Dossier du build web statique. Ignoré s'il ne contient pas d'index.html. */
  webDir?: string | undefined;
  logger?: FastifyServerOptions['logger'];
  /** KALENDE_MODE : standalone (défaut) ou multi (#85). */
  mode?: Mode;
  /** Code d'installation attendu par /setup (chez soi, base vide). */
  setupCode?: string | undefined;
  /** KALENDE_SIGNUP=open : inscription ouverte (service seulement, fermée par défaut). */
  signupOpen?: boolean;
  /** Envoi des mails (#32) ; absent : aucun mail. */
  mail?: MailService | null;
  /** KALENDE_SECRET : clé des codes à 6 chiffres. */
  secret?: string;
  /** Remplacent l'envoi des mails après une inscription ou une invitation (tests). */
  onSignup?: SessionOptions['onSignup'];
  onInvite?: UserRouteOptions['onInvite'];
  /** Essais par client sur les routes publiques de /auth et les invitations. */
  loginRateLimit?: { max: number; timeWindow: string | number };
  /** Débit de toutes les autres routes de /api/v1, par compte connecté ou par adresse IP (#75). */
  apiRateLimit?: { max: number; timeWindow: string | number };
  /** Horloge, remplaçable dans les tests. */
  now?: () => Date;
  /** Proxys de confiance (TRUST_PROXY) ; false = X-Forwarded-For ignoré. */
  trustProxy?: TrustProxy;
  /** Délai de la vérification de la base par /api/ready, en millisecondes (#57). */
  readyTimeoutMs?: number;
  /** Origines autorisées en CORS (CORS_ORIGINS) ; vide = CORS désactivé. */
  corsOrigins?: string[];
  /** Taille maximale d'une icône d'abonnement (KALENDE_ICON_MAX_BYTES). */
  iconMaxBytes?: number;
  /** Bibliothèque d'icônes (KALENDE_ICON_LIBRARY, #81) ; null : désactivée (défaut des tests). */
  iconLibrary?: string | null;
  /** Téléchargement des icônes de la bibliothèque (tests). */
  iconFetch?: typeof fetch;
  /** Autorise de nouvelles écritures dans une autre devise quand un taux existe. */
  ratesEnabled?: boolean;
  /** KALENDE_DEMO=on (#65) : compte public, actions qui bloqueraient la démo refusées (403 demo_mode). */
  demo?: boolean;
  webhookSecret?: string;
  webhookNetwork?: Partial<WebhookNetwork>;
}

export const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** Chemin sous /api : réponses de l'API, jamais de page du web. */
const isApiPath = (url: string) => {
  const path = url.split('?')[0] ?? '';
  return path === '/api' || path.startsWith('/api/');
};

/**
 * Démo (#65) : ce qui permettrait de prendre le compte public, de gêner les autres visiteurs ou
 * d'envoyer des fichiers. Les clés sont « MÉTHODE route » ; une fonction juge le corps.
 */
const DEMO_BLOCKED: Record<string, true | ((body: Record<string, unknown>) => boolean)> = {
  'PUT /api/v1/auth/password': true,
  'POST /api/v1/auth/password/forgot': true,
  'POST /api/v1/auth/password/reset': true,
  'POST /api/v1/auth/email/verification': true,
  'POST /api/v1/auth/verify/resend': true,
  // Mon compte : seule la langue peut changer.
  'PATCH /api/v1/auth/me': (body) => Object.keys(body).some((key) => key !== 'locale'),
  // Suppression du compte ou des données du foyer : jamais sur la démo.
  'DELETE /api/v1/auth/me': true,
  'POST /api/v1/household/purge': true,
  'POST /api/v1/users': true,
  // Rejoindre un autre espace ferait quitter la démo au compte public.
  'POST /api/v1/auth/join': true,
  'PATCH /api/v1/users/:id': true,
  'POST /api/v1/users/:id/temporary-password': true,
  // Le nom du foyer est vu par tous les visiteurs.
  'PATCH /api/v1/household': (body) => 'name' in body,
  'PUT /api/v1/commitments/:id/icon': true,
  // Un jeton créé sur la démo survivrait aux visiteurs : refusé (#67).
  'POST /api/v1/auth/tokens': true,
};

const BEFORE_PASSWORD_CHANGE = new Set([
  'GET /api/v1/auth/me',
  'HEAD /api/v1/auth/me',
  'PUT /api/v1/auth/password',
  'POST /api/v1/auth/logout',
]);

export async function buildApp({
  db,
  webDir,
  logger = false,
  mode = 'standalone',
  setupCode,
  signupOpen = false,
  mail = null,
  secret = '',
  onSignup = mail ? async (outcome) => mail.signup(outcome) : undefined,
  onInvite = mail ? async (outcome) => mail.invite(outcome) : undefined,
  loginRateLimit = { max: 10, timeWindow: '1 minute' },
  apiRateLimit = API_RATE_LIMIT,
  now = () => new Date(),
  trustProxy = false,
  corsOrigins = [],
  readyTimeoutMs = 2000,
  iconMaxBytes = DEFAULT_ICON_MAX_BYTES,
  iconLibrary = null,
  iconFetch,
  ratesEnabled = true,
  demo = false,
  webhookSecret = secret,
  webhookNetwork,
}: AppOptions) {
  const app = Fastify({
    logger,
    // Identifiant de requête (#56) : 16 caractères hexadécimaux, faciles à recopier, présents sur
    // chaque ligne de journal de la requête (reqId). Jamais repris d'un en-tête du client.
    genReqId: () => randomBytes(8).toString('hex'),
    requestIdHeader: false,
    // Adresse du client derrière le proxy (limite d'essais) ; désactivé, X-Forwarded-For est ignoré.
    trustProxy,
    // Champs inconnus refusés (pas retirés en silence), aucun changement de type implicite.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: true } },
  });
  app.decorate('db', db);
  app.decorate('mode', mode);
  app.decorate('now', now);
  app.decorate('mail', mail);
  app.decorate('ratesEnabled', ratesEnabled);
  mail?.useLogger(app.log);
  // Arrêt : les mails en cours partent avant la fermeture.
  app.addHook('onClose', async () => {
    await mail?.idle();
  });
  app.decorateRequest('session', null);
  const iconPreviews = iconLibrary
    ? new IconPreviews({ base: iconLibrary, maxBytes: iconMaxBytes, ...(iconFetch ? { fetcher: iconFetch } : {}) })
    : null;
  // En-têtes de sécurité sur toute réponse (bonnes pratiques OWASP), sans dépendance :
  // - nosniff : un contenu n'est jamais réinterprété (ex. une réponse lue comme script) ;
  // - no-referrer : l'adresse d'une page (lien de mail avec jeton) ne part vers aucun autre site ;
  // - DENY et frame-ancestors : Kalende ne s'affiche dans le cadre d'aucun site (clickjacking).
  // Réponses de l'API : no-store, sauf celles qui fixent leur propre cache (icônes).
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Request-Id', request.id);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    if (!reply.hasHeader('Content-Security-Policy')) reply.header('Content-Security-Policy', "frame-ancestors 'none'");
    if (isApiPath(request.url) && !reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    return payload;
  });
  registerCors(app, corsOrigins);
  const root = webDir ? resolve(webDir) : undefined;
  const serveWeb = root !== undefined && existsSync(join(root, 'index.html'));

  // Erreurs au format RFC 9457, comme dans le contrat d'API.
  app.setErrorHandler((error: FastifyError | ApiError, request, reply) => {
    if (error instanceof ApiError) return sendProblem(reply, error.status, error.code, error.errors);
    if (error.validation) {
      const errors = error.validation.map((issue) => {
        const missing = (issue.params as { missingProperty?: string }).missingProperty;
        const path = issue.instancePath.replace(/^\//, '').replaceAll('/', '.');
        // Code stable = mot-clé du schéma (required, maxLength, format…) ; seules les bornes et le
        // format attendus sont repris, jamais une valeur envoyée.
        const raw = issue.params as { limit?: unknown; format?: unknown };
        const params: Record<string, string | number> = {};
        if (typeof raw.limit === 'number') params.limit = raw.limit;
        if (typeof raw.format === 'string') params.format = raw.format;
        return {
          field: [path, missing].filter(Boolean).join('.') || (error.validationContext ?? 'body'),
          code: issue.keyword,
          message: issue.message ?? 'invalide',
          ...(Object.keys(params).length > 0 ? { params } : {}),
        };
      });
      return sendProblem(reply, 422, 'validation_failed', errors);
    }
    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error({ err: errorLogFields(error) }, 'erreur interne');
      return sendProblem(reply, status, 'internal_error');
    }
    if (status === 429) return sendProblem(reply, 429, 'rate_limited');
    return sendProblem(reply, status, 'bad_request');
  });

  app.get(
    '/api/health',
    {
      schema: {
        response: {
          200: { type: 'object', required: ['status'], properties: { status: { type: 'string' } } },
        },
      },
    },
    async () => ({ status: 'ok' }),
  );

  // Disponibilité (#57) : l'application répond ET la base aussi. Réponse sans détail interne (ni
  // message d'erreur, ni nom d'hôte) ; délai borné, pour qu'une base figée ne fige pas la supervision.
  // /api/health reste la vivacité seule (contrôle du conteneur, sans dépendre de la base).
  app.get(
    '/api/ready',
    {
      schema: {
        response: {
          200: { type: 'object', required: ['status'], properties: { status: { type: 'string' } } },
          503: { type: 'object', required: ['status'], properties: { status: { type: 'string' } } },
        },
      },
    },
    async (request, reply) => {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('délai dépassé')), readyTimeoutMs);
      });
      try {
        // Le délai du pilote libère aussi la connexion si PostgreSQL ne répond plus.
        const probe = { text: 'SELECT 1', query_timeout: readyTimeoutMs };
        await Promise.race([db.query(probe), timeout]);
        return { status: 'ok' };
      } catch (error) {
        request.log.warn(errorLogFields(error), 'base injoignable');
        return reply.code(503).header('Retry-After', '5').send({ status: 'unavailable' });
      } finally {
        clearTimeout(timer);
      }
    },
  );

  await app.register(
    async (v1) => {
      // Routes de connexion, d'inscription et d'invitation : limite basse comptée dès l'arrivée de
      // la requête, corps invalide compris (comme avant la 0.6).
      const strictLimit = { ...loginRateLimit, hook: 'onRequest' as const };
      const authenticatedLimit = { ...loginRateLimit, hook: 'preValidation' as const };
      // Débit (#75) : toutes les routes, compté par compte une fois la session lue (preHandler),
      // sinon par adresse IP. Les routes de connexion et d'invitation gardent leur limite plus basse.
      await v1.register(fastifyRateLimit, {
        global: true,
        hook: 'preHandler',
        max: apiRateLimit.max,
        timeWindow: apiRateLimit.timeWindow,
        keyGenerator: (request) => (request.session ? `user:${request.session.user.id}` : `ip:${request.ip}`),
      });

      // Réserve une tentative par adresse avant de chercher un jeton. Un jeton reconnu rend sa
      // place et la requête rejoint le quota normal de son compte.
      const authAttempts = v1.createRateLimit({ keyGenerator: (request) => request.ip });
      v1.addHook('onRequest', async (request, reply) => {
        if (request.routeOptions.config.public) return;
        const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(request.headers.authorization ?? '');
        if (!match) throw unauthorized();
        const attempt = await authAttempts(request);
        if (!attempt.isAllowed && attempt.isExceeded) {
          await authAttempts(request, { refund: true });
          reply.header('Retry-After', String(Math.max(1, attempt.ttlInSeconds)));
          throw new ApiError(429, 'rate_limited');
        }
        const bearer = match[1] as string;
        // Jeton personnel (#67) : son compte, ses droits (lecture seule ou lecture-écriture).
        if (bearer.startsWith(TOKEN_PREFIX)) {
          const { rows } = await db.query<UserRow & { token_id: string; token_scope: 'read' | 'write' }>(
            `WITH found AS (
               SELECT t.id AS token_id, t.scope AS token_scope, u.*
               FROM api_token t JOIN app_user u ON u.id = t.user_id
               WHERE t.token_hash = $1 AND (t.expires_at IS NULL OR t.expires_at > now()) AND u.disabled_at IS NULL
             ), touched AS (
               UPDATE api_token SET last_used_at = now()
               WHERE id = (SELECT token_id FROM found)
                 AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')
             )
             SELECT * FROM found`,
            [hashToken(bearer)],
          );
          const row = rows[0];
          if (!row) throw unauthorized();
          await authAttempts(request, { refund: true });
          request.session = { id: row.token_id, user: row, token: { id: row.token_id, scope: row.token_scope } };
          if (row.must_change_password) throw new ApiError(403, 'password_change_required');
          assertTokenAllowed(request.method, request.routeOptions.url ?? '', row.token_scope);
          return;
        }
        // Dernière utilisation notée au plus toutes les 5 minutes : une lecture n'écrit pas en base
        // à chaque requête. Une seule requête SQL dans tous les cas.
        const { rows } = await db.query<UserRow & { session_id: string }>(
          `WITH found AS (
             SELECT s.id AS session_id, u.*
             FROM session s JOIN app_user u ON u.id = s.user_id
             WHERE s.token_hash = $1 AND s.expires_at > now() AND u.disabled_at IS NULL
           ), touched AS (
             UPDATE session SET last_used_at = now()
             WHERE id = (SELECT session_id FROM found)
               AND last_used_at < now() - interval '5 minutes'
           )
           SELECT * FROM found`,
          [hashToken(bearer)],
        );
        const row = rows[0];
        if (!row) throw unauthorized();
        await authAttempts(request, { refund: true });
        request.session = { id: row.session_id, user: row };
        // Mot de passe provisoire : seulement de quoi le remplacer ou se déconnecter.
        const route = `${request.method} ${request.routeOptions.url}`;
        if (row.must_change_password && !BEFORE_PASSWORD_CHANGE.has(route)) {
          throw new ApiError(403, 'password_change_required');
        }
      });

      if (demo) {
        v1.addHook('preValidation', async (request) => {
          const rule = DEMO_BLOCKED[`${request.method} ${request.routeOptions.url}`];
          const body = (request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body) ? request.body : {}) as Record<string, unknown>;
          if (rule === true || (typeof rule === 'function' && rule(body))) throw new ApiError(403, 'demo_mode');
        });
      }

      // Adresse mail : espaces de début et de fin retirés avant la validation.
      v1.addHook('preValidation', async (request) => {
        const body = request.body as { email?: unknown } | null;
        if (body && typeof body === 'object' && typeof body.email === 'string') body.email = body.email.trim();
      });

      await v1.register(sessionRoutes, { version, signupOpen, loginRateLimit: strictLimit, authenticatedLimit, iconLibrary: iconLibrary !== null, demo, ...(onSignup ? { onSignup } : {}) });
      await v1.register(userRoutes, { rateLimit: authenticatedLimit, ...(onInvite ? { onInvite } : {}) });
      await v1.register(verifyRoutes, { mail, secret, rateLimit: strictLimit });
      await v1.register(passwordRoutes, { mail, secret, rateLimit: strictLimit });
      await v1.register(joinRoutes, { rateLimit: authenticatedLimit });
      await v1.register(accountRoutes, { rateLimit: authenticatedLimit });
      await v1.register(setupRoutes, { setupCode, rateLimit: strictLimit });
      await v1.register(householdRoutes, { rateLimit: authenticatedLimit });
      await v1.register(commitmentRoutes);
      await v1.register(iconRoutes, { iconMaxBytes, iconLibrary, iconPreviews });
      await v1.register(revisionRoutes);
      await v1.register(statsRoutes);
      await v1.register(webhookRoutes, {
        demo,
        version,
        key: webhookKey(webhookSecret),
        network: { ...webhookNetwork, allowPrivate: mode === 'standalone' && webhookNetwork?.allowPrivate === true },
      });
      await v1.register(referenceRoutes);
      await v1.register(incomeRoutes);
      await v1.register(occurrenceRoutes);
      await v1.register(currencyRoutes);
      await v1.register(tokenRoutes);
      await v1.register(exportRoutes);
    },
    { prefix: '/api/v1' },
  );

  if (serveWeb) {
    const immutableDir = join(root, '_app', 'immutable') + sep;
    await app.register(fastifyStatic, {
      root,
      // #76 : les fichiers de /_app/immutable/ portent une empreinte dans leur nom et ne changent
      // jamais : un an en cache. Le reste (index.html, version.json…) est revalidé à chaque fois,
      // pour qu'une mise en ligne soit vue tout de suite.
      setHeaders: (reply, path) => {
        reply.header(
          'Cache-Control',
          path.startsWith(immutableDir) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    const isPage =
      serveWeb &&
      request.method === 'GET' &&
      path !== '/api' &&
      !path.startsWith('/api/') &&
      (request.headers.accept ?? '').includes('text/html');
    // Rechargement d'une route du web : l'application statique gère l'URL.
    return isPage ? reply.sendFile('index.html') : sendProblem(reply, 404, 'not_found');
  });

  return app;
}
