import type { FastifyPluginAsync } from 'fastify';
import { revokeAccess } from '../sessions.ts';
import { hashPassword } from '../auth.ts';
import { transaction } from '../db.ts';
import type { MailService } from '../mail/service.ts';
import { ApiError } from '../problem.ts';
import { Password } from '../schemas.ts';
import { consumeCode, consumeToken } from '../tokens.ts';
import { findByIdentifier, sameEmail, uniqueViolation, type UserRow } from '../users.ts';

export interface PasswordOptions {
  mail: MailService | null;
  secret: string;
  rateLimit: { max: number; timeWindow: string | number };
}

const Identifier = { type: 'string', minLength: 1, maxLength: 254 };

type ResetBody = ({ token: string } | { identifier: string; code: string }) & { newPassword: string };

// Mot de passe oublié (#34, #108) et première connexion d'un membre invité.
export const passwordRoutes: FastifyPluginAsync<PasswordOptions> = async (app, opts) => {
  const { db } = app;

  // 202 identique que l'identifiant corresponde à un compte ou non.
  app.post<{ Body: { identifier: string } }>(
    '/auth/password/forgot',
    {
      config: { public: true, rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['identifier'],
          properties: { identifier: Identifier },
        },
      },
    },
    async (request, reply) => {
      // Réglage de l'instance : ne dit rien d'un compte.
      if (!opts.mail) throw new ApiError(409, 'mail_disabled');
      opts.mail.forgotPassword(app.mode, request.body.identifier);
      return reply.code(202).send({ status: 'accepted' });
    },
  );

  app.post<{ Body: ResetBody }>(
    '/auth/password/reset',
    {
      config: { public: true, rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['newPassword'],
          properties: {
            token: { type: 'string', maxLength: 200 },
            identifier: Identifier,
            code: { type: 'string', pattern: '^[0-9]{6}$' },
            newPassword: Password,
          },
          if: { required: ['token'] },
          then: { not: { anyOf: [{ required: ['identifier'] }, { required: ['code'] }] } },
          else: { required: ['identifier', 'code'] },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const passwordHash = await hashPassword(body.newPassword);
      const consumeProof = async (client: Parameters<typeof consumeCode>[0]) => {
        if ('token' in body) return consumeToken(client, body.token, ['reset_password', 'invite']);
        const account = await findByIdentifier(client, app.mode, body.identifier);
        if (!account) return null;
        return consumeCode(client, opts.secret, account.id, 'reset_password', body.code);
      };
      // Faux : jeton refusé. Adresse prise entre-temps : la transaction est annulée.
      const done = await transaction(db, async (client) => {
        const used = await consumeProof(client);
        if (!used) return false;
        const { rows } = await client.query<UserRow>(
          'SELECT * FROM app_user WHERE id = $1 AND disabled_at IS NULL FOR UPDATE',
          [used.user_id],
        );
        const user = rows[0];
        if (!user) return false;
        const accepts = used.purpose === 'invite' && sameEmail(user.pending_email, used.email);
        // Le lien ne prouve que l'adresse à laquelle il a été envoyé.
        if (!accepts && used.email !== null && !sameEmail(user.email, used.email)) return false;
        await client.query(
          `UPDATE app_user SET password_hash = $2, must_change_password = false, signup_pending = false,
             email = $3, pending_email = $4, email_verified_at = $5
           WHERE id = $1`,
          [
            user.id,
            passwordHash,
            accepts ? user.pending_email : user.email,
            accepts ? null : user.pending_email,
            accepts ? new Date() : (user.email_verified_at ?? new Date()),
          ],
        );
        // Toutes les sessions fermées ; les autres liens en attente ne servent plus.
        await revokeAccess(client, used.user_id);
        await client.query('UPDATE email_token SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [used.user_id]);
        return true;
      }).catch((error: unknown) => {
        if (uniqueViolation(error) !== null) return false;
        throw error;
      });
      // Jeton inconnu, expiré, utilisé, ou compte désactivé : même réponse.
      if (!done) throw new ApiError(422, 'invalid_token');
      return reply.code(204).send();
    },
  );
};
