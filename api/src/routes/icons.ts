import { createHash } from 'node:crypto';
import type { FastifyError, FastifyPluginAsync } from 'fastify';
import { transaction } from '../db.ts';
import { loadCommitment, toCommitment } from '../entries.ts';
import { detectIconType, ICON_TYPES, type IconType } from '../icons.ts';
import { IconLibraryError, type IconPreviews, isLibraryIcon, searchIcons } from '../icon-library.ts';
import { LIMITS, limitReached } from '../limits.ts';
import { ApiError, invalid, notFound, sendProblem } from '../problem.ts';
import { todayIn } from '../recurrence.ts';
import { IdParams } from '../schemas.ts';
import { householdOf } from '../users.ts';
import { getHousehold } from './household.ts';

const unsupportedIconType = () => new ApiError(415, 'unsupported_icon_type');
const invalidIcon = () => new ApiError(422, 'invalid_icon');

/** If-None-Match : liste d'ETags, éventuellement faibles (W/). */
const matchesEtag = (header: string | undefined, etag: string) =>
  (header ?? '').split(',').some((value) => value.trim().replace(/^W\//, '') === etag);

interface IconOptions {
  iconMaxBytes: number;
  /** Adresse de la bibliothèque d'icônes (#81) ; null : désactivée. */
  iconLibrary: string | null;
  /** Aperçus (#93) ; null avec la bibliothèque désactivée. */
  iconPreviews: IconPreviews | null;
}

const iconLibraryDisabled = () => new ApiError(409, 'icon_library_disabled');

export const iconRoutes: FastifyPluginAsync<IconOptions> = async (app, { iconMaxBytes, iconLibrary, iconPreviews }) => {
  const { db } = app;
  const today = async (householdId: string) => todayIn((await getHousehold(db, householdId)).timezone, app.now());

  async function libraryIcon(name: string) {
    if (!iconPreviews) throw iconLibraryDisabled();
    try {
      return await iconPreviews.get(name);
    } catch (error) {
      if (error instanceof IconLibraryError && error.reason === 'too_large') throw new ApiError(413, 'icon_too_large');
      throw new ApiError(502, 'icon_library_unavailable');
    }
  }

  // Icône personnalisée (#52) : tout membre du foyer, comme pour modifier l'abonnement.
  // Plugin à part : le corps binaire et sa limite de taille ne valent que pour cet envoi.
  await app.register(async (upload) => {
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser([...ICON_TYPES], { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    upload.setErrorHandler((error: FastifyError, _request, reply) => {
      if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return sendProblem(reply, 413, 'icon_too_large');
      if (error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return sendProblem(reply, 415, 'unsupported_icon_type');
      // Le reste : gestionnaire d'erreurs général.
      throw error;
    });

    upload.put<{ Params: { id: string }; Body: Buffer | undefined }>(
      '/commitments/:id/icon',
      { bodyLimit: iconMaxBytes, schema: { params: IdParams } },
      async (request) => {
        const data = request.body;
        // Sans Content-Type ni corps, aucun analyseur n'est appelé.
        if (!data) throw unsupportedIconType();
        const declared = (request.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
        const detected = detectIconType(data);
        if (!detected || detected !== declared) throw invalidIcon();
        const { id } = request.params;
        const householdId = householdOf(request);
        await storeIcon(householdId, id, detected, data);
        return toCommitment(await loadCommitment(db, householdId, id), await today(householdId));
      },
    );
  });

  /** Enregistre l'icône depuis l'abonnement du foyer : rien n'est écrit pour celui d'un autre (404). */
  async function storeIcon(householdId: string, id: string, type: IconType, data: Buffer): Promise<void> {
    await transaction(db, async (client) => {
      await getHousehold(client, householdId, true);
      // Plafond du foyer (#75) : l'icône remplacée ne compte pas.
      const used = await client.query<{ n: number }>(
        'SELECT coalesce(sum(byte_size), 0)::bigint AS n FROM commitment_icon WHERE household_id = $1 AND entry_id <> $2',
        [householdId, id],
      );
      if ((used.rows[0]?.n ?? 0) + data.length > LIMITS.iconBytes) throw limitReached('icon', LIMITS.iconBytes);
      const { rowCount } = await client.query(
        `INSERT INTO commitment_icon (entry_id, household_id, content_type, data, byte_size, sha256)
         SELECT id, household_id, $3, $4, $5, $6 FROM recurring_entry
         WHERE id = $1 AND household_id = $2 AND direction = 'expense'
         ON CONFLICT (entry_id) DO UPDATE
           SET content_type = excluded.content_type, data = excluded.data, byte_size = excluded.byte_size,
               sha256 = excluded.sha256, updated_at = now()`,
        [id, householdId, type, data, data.length, createHash('sha256').update(data).digest('hex')],
      );
      if (rowCount === 0) throw notFound();
    });
  }

  // Bibliothèque d'icônes (#81) : la recherche se fait dans la liste figée de l'image, sans appel.
  app.get<{ Querystring: { q: string } }>(
    '/icon-library',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['q'],
          properties: { q: { type: 'string', minLength: 1, maxLength: 80 } },
        },
      },
    },
    async (request) => {
      if (!iconLibrary) throw iconLibraryDisabled();
      return { results: searchIcons(request.query.q).map((name) => ({ name })) };
    },
  );

  // Aperçu d'une icône (#93) : l'image vient de la source fixe, pour un nom de la liste figée
  // seulement. Route publique : aucune donnée de foyer, et le web peut l'afficher dans une <img>.
  app.get<{ Params: { name: string } }>(
    '/icon-library/:name/preview',
    {
      config: { public: true },
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          // Pas de motif ni de longueur ici : un nom forgé ou une adresse donnent 404, pas une
          // erreur de saisie.
          properties: { name: { type: 'string' } },
        },
      },
    },
    async (request, reply) => {
      if (!iconLibrary || !iconPreviews) throw iconLibraryDisabled();
      const { name } = request.params;
      if (!isLibraryIcon(name)) throw notFound();
      const preview = await libraryIcon(name);
      reply
        .header('ETag', preview.etag)
        // Contenu d'un commit épinglé : cache navigateur d'un jour, revalidé ensuite par l'ETag.
        .header('Cache-Control', 'public, max-age=86400')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox");
      if (matchesEtag(request.headers['if-none-match'], preview.etag)) return reply.code(304).send();
      return reply.type(preview.contentType).send(preview.data);
    },
  );

  // Choix d'une icône de la bibliothèque : seul ce nom, pris dans la liste figée, est téléchargé.
  app.put<{ Params: { id: string }; Body: { name: string } }>(
    '/commitments/:id/icon/library',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        params: IdParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: { name: { type: 'string', pattern: '^[a-z0-9-]{1,80}$' } },
        },
      },
    },
    async (request) => {
      if (!iconPreviews) throw iconLibraryDisabled();
      const { id } = request.params;
      const { name } = request.body;
      const householdId = householdOf(request);
      if (!isLibraryIcon(name)) throw invalid('name', 'icône inconnue', 'validation_failed', 'unknown_icon');
      // Abonnement d'un autre foyer : 404 avant toute lecture de la bibliothèque.
      await loadCommitment(db, householdId, id);
      const preview = await libraryIcon(name);
      await storeIcon(householdId, id, preview.contentType, preview.data);
      return toCommitment(await loadCommitment(db, householdId, id), await today(householdId));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/commitments/:id/icon',
    { schema: { params: IdParams } },
    async (request, reply) => {
      const { rows } = await db.query<{ content_type: string; data: Buffer; sha256: string }>(
        'SELECT content_type, data, sha256 FROM commitment_icon WHERE entry_id = $1 AND household_id = $2',
        [request.params.id, householdOf(request)],
      );
      const icon = rows[0];
      if (!icon) throw notFound();
      const etag = `"${icon.sha256}"`;
      // no-cache : l'adresse ne change pas quand l'icône change, et la session est revérifiée.
      reply
        .header('ETag', etag)
        .header('Cache-Control', 'private, no-cache')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox");
      if (matchesEtag(request.headers['if-none-match'], etag)) return reply.code(304).send();
      return reply.type(icon.content_type).send(icon.data);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/commitments/:id/icon',
    { schema: { params: IdParams } },
    async (request) => {
      const { id } = request.params;
      const householdId = householdOf(request);
      const { rowCount } = await db.query('DELETE FROM commitment_icon WHERE entry_id = $1 AND household_id = $2', [
        id,
        householdId,
      ]);
      if (rowCount === 0) throw notFound();
      return toCommitment(await loadCommitment(db, householdId, id), await today(householdId));
    },
  );
};
