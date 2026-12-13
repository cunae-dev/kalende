// Mon compte (#60) : nom affiché, pseudo chez soi, adresse et sa confirmation.
import type { FastifyPluginAsync } from 'fastify';
import { dummyPasswordHash, verifyPassword } from '../auth.ts';
import { transaction, type Db } from '../db.ts';
import { ApiError, forbidden, invalid, unauthorized } from '../problem.ts';
import { lockActor, revokeAccess } from '../sessions.ts';
import { Email, Name, Username } from '../schemas.ts';
import { sameEmail, toUser, uniqueViolation, type UserRow } from '../users.ts';
import { LocaleSchema } from '../locale.ts';

export interface AccountOptions {
  rateLimit: { max: number; timeWindow: string | number };
}

interface Changes {
  username?: string;
  displayName?: string;
  email?: string | null;
  currentPassword?: string;
  /** Langue (#83) ; null : retour au défaut. Sans mot de passe. */
  locale?: string | null;
}

/** Colonnes à écrire pour un changement d'adresse, selon le mode et l'envoi des mails. */
function emailColumns(user: UserRow, email: string | null, mode: string, mailEnabled: boolean): Partial<UserRow> {
  if (email === null) {
    // En multi, l'adresse est l'identifiant.
    if (mode === 'multi') throw new ApiError(409, 'email_required');
    return { email: null, email_verified_at: null, pending_email: null };
  }
  // Même adresse, casse près : rien à confirmer.
  if (sameEmail(user.email, email)) return { email, pending_email: null };
  if (mailEnabled) return { pending_email: email };
  // Sans confirmation possible, changer d'identifiant en multi ferait perdre l'accès.
  if (mode === 'multi') throw new ApiError(409, 'mail_disabled');
  return { email, email_verified_at: null, pending_email: null };
}

/** Ce que la demande change à l'identifiant : pseudo, adresse ou les deux. */
function identityChanges(user: UserRow, { username, email }: Changes) {
  const pending = user.pending_email;
  return {
    username: username !== undefined && username !== user.username,
    email: email !== undefined && (email !== user.email || (pending !== null && email !== pending)),
  };
}

async function assertCurrentPassword(user: UserRow, password: string | undefined): Promise<void> {
  const hash = user.password_hash ?? (await dummyPasswordHash());
  if (!(await verifyPassword(password ?? '', hash))) {
    throw invalid('currentPassword', 'mot de passe actuel incorrect', 'invalid_current_password');
  }
}

/** Écrit les colonnes du compte ; un changement d'adresse annule les liens déjà envoyés. */
async function save(db: Db, userId: string, columns: Partial<UserRow>, emailChanges: boolean): Promise<UserRow> {
  const names = Object.keys(columns) as (keyof UserRow)[];
  const sets = names.map((name, index) => `${name} = $${index + 2}`).join(', ');
  try {
    return await transaction(db, async (client) => {
      const { rows } = await client.query<UserRow>(`UPDATE app_user SET ${sets} WHERE id = $1 RETURNING *`, [
        userId,
        ...names.map((name) => columns[name]),
      ]);
      if (emailChanges) await client.query('DELETE FROM email_token WHERE user_id = $1 AND used_at IS NULL', [userId]);
      return rows[0] as UserRow;
    });
  } catch (error) {
    const constraint = uniqueViolation(error);
    if (constraint === null) throw error;
    throw new ApiError(409, constraint === 'app_user_email_key' ? 'email_taken' : 'username_taken');
  }
}

export const accountRoutes: FastifyPluginAsync<AccountOptions> = async (app, opts) => {
  const { db } = app;

  app.get('/auth/me', async (request) => {
    if (!request.session) throw unauthorized();
    return toUser(request.session.user, app.mode);
  });

  app.patch<{ Body: Changes }>(
    '/auth/me',
    {
      config: { rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            username: Username,
            displayName: Name,
            email: { anyOf: [Email, { type: 'null' }] },
            currentPassword: { type: 'string', maxLength: 200 },
            locale: { anyOf: [LocaleSchema, { type: 'null' }] },
          },
        },
      },
    },
    async (request) => {
      if (!request.session) throw unauthorized();
      const user = request.session.user;
      const { username, displayName, email, currentPassword } = request.body;
      if (username !== undefined && app.mode === 'multi') throw new ApiError(403, 'multi_mode');

      const changes = identityChanges(user, request.body);
      if (changes.username || changes.email) await assertCurrentPassword(user, currentPassword);

      const columns: Partial<UserRow> = {};
      if (displayName !== undefined) columns.display_name = displayName;
      if (request.body.locale !== undefined) columns.locale = request.body.locale;
      if (changes.username) columns.username = username as string;
      if (changes.email) Object.assign(columns, emailColumns(user, email as string | null, app.mode, app.mail !== null));
      if (Object.keys(columns).length === 0) return toUser(user, app.mode);

      const updated = await save(db, user.id, columns, changes.email);
      if (changes.email && columns.pending_email) app.mail?.confirmEmail(user.id);
      return toUser(updated, app.mode);
    },
  );

  // Suppression de son propre compte (#112). Le dernier membre emporte le foyer ; un admin peut
  // aussi le supprimer explicitement. Les revenus dont le compte est le bénéficiaire partent avec
  // lui ; les autres données du foyer restent.
  app.delete<{ Body: { password: string; deleteHousehold?: boolean } }>(
    '/auth/me',
    {
      config: { rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['password'],
          properties: {
            password: { type: 'string', maxLength: 200 },
            deleteHousehold: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      if (!request.session) throw unauthorized();
      const session = request.session;
      const verifiedHash = session.user.password_hash;
      const wrongPassword = () => invalid('password', 'mot de passe incorrect', 'invalid_password');
      if (!(await verifyPassword(request.body.password, verifiedHash ?? (await dummyPasswordHash())))) throw wrongPassword();
      const deleteHousehold = request.body.deleteHousehold === true;
      await transaction(db, async (client) => {
        // Deux suppressions simultanées ne peuvent pas vider les derniers admins ; compte, rôle et
        // espace sont ceux relus sous verrou, jamais ceux de l'authentification.
        const { actor: user, others } = await lockActor(client, session);
        // Le calcul coûteux s'est fait avant le verrou : l'empreinte vérifiée doit être restée la même.
        if (user.password_hash !== verifiedHash) throw wrongPassword();
        if (deleteHousehold && user.role !== 'admin') throw forbidden();
        const removeHousehold = deleteHousehold || others.length === 0;
        if (!removeHousehold) {
          const anotherAdmin = others.some(
            (other) => other.role === 'admin' && other.disabled_at === null && other.password_hash !== null,
          );
          if (user.role === 'admin' && !anotherAdmin) throw new ApiError(409, 'last_admin');
          // Revenus dont ce compte est le bénéficiaire : supprimés avec lui (#112).
          await client.query('DELETE FROM recurring_entry WHERE household_id = $1 AND user_id = $2', [
            user.household_id,
            user.id,
          ]);
          await revokeAccess(client, user.id);
          await client.query('DELETE FROM app_user WHERE id = $1 AND household_id = $2', [user.id, user.household_id]);
          return;
        }
        // La session n'a pas de cascade depuis app_user : on ferme tous les comptes du foyer.
        await client.query(
          'DELETE FROM session WHERE user_id IN (SELECT id FROM app_user WHERE household_id = $1)',
          [user.household_id],
        );
        await client.query('DELETE FROM household WHERE id = $1', [user.household_id]);
      });
      return reply.code(204).send();
    },
  );

  app.post('/auth/email/verification', { config: { rateLimit: opts.rateLimit } }, async (request, reply) => {
    if (!request.session) throw unauthorized();
    const user = request.session.user;
    if (!app.mail) throw new ApiError(409, 'mail_disabled');
    if (!user.pending_email && !user.email) throw new ApiError(409, 'no_email');
    if (!user.pending_email && user.email_verified_at !== null) throw new ApiError(409, 'already_verified');
    app.mail.confirmEmail(user.id);
    return reply.code(202).send({ status: 'accepted' });
  });
};
