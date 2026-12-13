import type { FastifyPluginAsync } from 'fastify';
import type pg from 'pg';
import { transaction } from '../db.ts';
import type { MailService } from '../mail/service.ts';
import { dummyPasswordHash, verifyPassword } from '../auth.ts';
import { assertNotLocked, clearFailures, failureKey, recordFailure } from '../login-limit.ts';
import { ApiError } from '../problem.ts';
import { Email } from '../schemas.ts';
import { openSession } from '../sessions.ts';
import { consumeCode, consumeToken } from '../tokens.ts';
import { normalizeEmail, sameEmail, uniqueViolation, type UserRow } from '../users.ts';

export interface VerifyOptions {
  mail: MailService | null;
  secret: string;
  rateLimit: { max: number; timeWindow: string | number };
}

// Même réponse pour toute erreur : jeton ou code inconnu, expiré, utilisé, trop d'essais.
const invalidCode = () => new ApiError(422, 'invalid_code');
const passwordRequired = () =>
  new ApiError(422, 'password_required', [{ field: 'password', code: 'password_required', message: 'mot de passe de l’inscription demandé' }]);
class InvalidSignupPassword extends ApiError {
  readonly key: string;

  constructor(key: string) {
    super(422, 'invalid_password', [{ field: 'password', code: 'invalid_password', message: 'mot de passe incorrect' }]);
    this.key = key;
  }
}

export const verifyRoutes: FastifyPluginAsync<VerifyOptions> = async (app, opts) => {
  const { db } = app;

  /**
   * Applique un lien ou un code validé. Inscription en attente : validée, et on ouvrira une session.
   * Sinon : seule l'adresse à laquelle le lien est parti est confirmée. null : rien à confirmer.
   */
  async function confirm(client: pg.PoolClient, userId: string, sentTo: string | null) {
    const { rows } = await client.query<UserRow>(
      'SELECT * FROM app_user WHERE id = $1 AND disabled_at IS NULL FOR UPDATE',
      [userId],
    );
    const user = rows[0];
    if (!user) return null;
    // Le lien et le code d'un même mail ne servent qu'une fois.
    await client.query(
      "UPDATE email_token SET used_at = now() WHERE user_id = $1 AND purpose = 'verify_email' AND used_at IS NULL",
      [userId],
    );
    const proven = sentTo ?? user.email;
    const changed = sameEmail(user.pending_email, proven);
    if (!changed && !sameEmail(user.email, proven)) return null;
    const updated = await client.query<UserRow>(
      `UPDATE app_user SET signup_pending = false,
         email = CASE WHEN $2 THEN pending_email ELSE email END,
         pending_email = CASE WHEN $2 THEN NULL ELSE pending_email END,
         email_verified_at = CASE WHEN $2 THEN now() ELSE COALESCE(email_verified_at, now()) END
       WHERE id = $1 RETURNING *`,
      [userId, changed],
    );
    return { session: user.signup_pending ? await openSession(client, updated.rows[0] as UserRow, app.mode) : null };
  }

  // Lien (jeton) ou, pour une inscription, code à 6 chiffres.
  app.post<{ Body: ({ token: string } | { email: string; code: string }) & { password?: string } }>(
    '/auth/verify',
    {
      config: { public: true, rateLimit: opts.rateLimit },
      schema: {
        body: {
          oneOf: [
            {
              type: 'object',
              additionalProperties: false,
              required: ['token'],
              properties: { token: { type: 'string', maxLength: 200 }, password: { type: 'string', maxLength: 200 } },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['email', 'code'],
              properties: { email: Email, code: { type: 'string', pattern: '^[0-9]{6}$' }, password: { type: 'string', maxLength: 200 } },
            },
          ],
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      /**
       * Inscription en attente (#75) : le mot de passe choisi à l'inscription est redemandé. Un tiers
       * qui a réinscrit l'adresse avec son propre mot de passe ne peut donc pas faire valider le
       * compte par la personne qui reçoit le mail. Toute erreur annule la transaction : le lien ou
       * le code reste valable.
       */
      const assertSignupPassword = async (client: pg.PoolClient, userId: string) => {
        const { rows } = await client.query<{ signup_pending: boolean; password_hash: string | null }>(
          'SELECT signup_pending, password_hash FROM app_user WHERE id = $1',
          [userId],
        );
        const user = rows[0];
        if (!user?.signup_pending) return;
        if (body.password === undefined) throw passwordRequired();
        const key = failureKey({ id: userId }, '');
        await assertNotLocked(client, key, (seconds) => reply.header('Retry-After', String(seconds)));
        if (!(await verifyPassword(body.password, user.password_hash ?? (await dummyPasswordHash())))) {
          throw new InvalidSignupPassword(key);
        }
        await clearFailures(client, key);
      };
      const done = await transaction(db, async (client) => {
        if ('token' in body) {
          const used = await consumeToken(client, body.token, ['verify_email']);
          if (!used) return null;
          await assertSignupPassword(client, used.user_id);
          return confirm(client, used.user_id, used.email);
        }
        const { rows } = await client.query<{ id: string }>(
          'SELECT id FROM app_user WHERE lower(email) = $1 AND signup_pending AND disabled_at IS NULL',
          [normalizeEmail(body.email)],
        );
        const id = rows[0]?.id;
        if (!id || !(await consumeCode(client, opts.secret, id, 'verify_email', body.code))) return null;
        await assertSignupPassword(client, id);
        return confirm(client, id, null);
      }).catch(async (error: unknown) => {
        // La transaction a libéré sa connexion et annulé la consommation du lien ou du code.
        // On inscrit l'échec à part pour qu'il reste compté malgré cette annulation.
        if (error instanceof InvalidSignupPassword) await recordFailure(db, error.key);
        if (uniqueViolation(error) !== null) return null;
        throw error;
      });
      // Erreur hors de la transaction : un essai de code faux reste compté.
      if (!done) throw invalidCode();
      if (!done.session) return reply.code(204).send();
      return reply.code(201).send(done.session);
    },
  );

  // Renvoi du mail de validation : 202 identique dans tous les cas.
  app.post<{ Body: { email: string } }>(
    '/auth/verify/resend',
    {
      config: { public: true, rateLimit: opts.rateLimit },
      schema: {
        body: { type: 'object', additionalProperties: false, required: ['email'], properties: { email: Email } },
      },
    },
    async (request, reply) => {
      opts.mail?.resendVerification(request.body.email);
      return reply.code(202).send({ status: 'accepted' });
    },
  );
};
