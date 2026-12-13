import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { lockActor, revokeAccess } from '../sessions.ts';
import type pg from 'pg';
import { hashPassword } from '../auth.ts';
import { transaction } from '../db.ts';
import type { Mode } from '../mode.ts';
import { ApiError, forbidden, notFound, unauthorized } from '../problem.ts';
import { Email, IdParams, Name, Username } from '../schemas.ts';
import { groupedSecret, randomUsername } from '../secrets.ts';
import { householdOf, normalizeEmail, toUser, uniqueViolation, type UserRow } from '../users.ts';
import { getHousehold } from './household.ts';
import { assertBelow, LIMITS } from '../limits.ts';

const Role = { enum: ['admin', 'user'] } as const;

export function requireAdmin(request: FastifyRequest): void {
  if (request.session?.user.role !== 'admin') throw forbidden();
}

export type InviteOutcome = {
  /**
   * created : lien pour choisir son mot de passe ; join : l'adresse a un compte actif dans un autre
   * espace, lien pour le rejoindre (en quittant le sien) ; exists : déjà membre, ou compte inactif.
   */
  kind: 'created' | 'join' | 'exists';
  user: UserRow;
  address: string;
  /** Compte existant qui recevra le lien pour rejoindre l'espace (kind join seulement). */
  account?: UserRow;
};

export interface UserRouteOptions {
  /** Après une invitation (mail avec lien, #32 et #34). */
  onInvite?: (outcome: InviteOutcome) => Promise<void>;
  /** Limite d'invitations par client. */
  rateLimit: { max: number; timeWindow: string | number };
}

/** Refuse un changement qui laisserait le foyer sans admin actif ; un invité sans mot de passe ne compte pas. */
async function assertAnotherActiveAdmin(client: pg.PoolClient, householdId: string, userId: string): Promise<void> {
  const { rows } = await client.query(
    `SELECT 1 FROM app_user
     WHERE household_id = $1 AND role = 'admin' AND disabled_at IS NULL AND password_hash IS NOT NULL AND id <> $2
     LIMIT 1`,
    [householdId, userId],
  );
  if (rows.length === 0) throw new ApiError(409, 'last_admin');
}

/** 409 pour un pseudo ou une adresse déjà pris ; toute autre erreur est relancée. */
function taken(error: unknown): never {
  const constraint = uniqueViolation(error);
  if (constraint === null) throw error;
  throw new ApiError(409, constraint === 'app_user_email_key' ? 'email_taken' : 'username_taken');
}

/** Mot de passe provisoire : chez soi seulement. */
function assertSelfhost(mode: Mode): void {
  if (mode !== 'standalone') throw new ApiError(403, 'multi_mode');
}

type NewMember = { displayName: string; role: 'admin' | 'user' } & (
  | { access: 'invitation'; email: string }
  | { access: 'temporary_password'; username: string; email?: string }
);

export const userRoutes: FastifyPluginAsync<UserRouteOptions> = async (app, opts) => {
  const { db } = app;

  // Comptes du foyer de la session ; un non-admin ne voit que id et displayName.
  app.get('/users', async (request) => {
    const { rows } = await db.query<UserRow>(
      'SELECT * FROM app_user WHERE household_id = $1 ORDER BY lower(display_name), created_at',
      [householdOf(request)],
    );
    if (request.session?.user.role === 'admin') return rows.map((row) => toUser(row, app.mode));
    return rows.map((row) => ({ id: row.id, displayName: row.display_name }));
  });

  /**
   * Un compte invité apparaît toujours dans le foyer, que l'adresse soit libre ou déjà prise :
   * la liste des membres ne dit donc pas si une adresse a un compte. Seul le mail diffère.
   */
  async function invite(householdId: string, body: { email: string; displayName: string; role: string }, locale: string | null) {
    const address = normalizeEmail(body.email);
    return transaction(db, async (client) => {
      await getHousehold(client, householdId, true);
      await assertBelow(client, 'members', LIMITS.members, 'SELECT count(*)::int AS n FROM app_user WHERE household_id = $1', [householdId]);
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [address]);
      const { rows } = await client.query<UserRow>(
        `SELECT * FROM app_user
         WHERE household_id = $1 AND (lower(email) = $2 OR lower(pending_email) = $2 AND password_hash IS NULL)
         ORDER BY password_hash IS NULL LIMIT 1`,
        [householdId, address],
      );
      const member = rows[0];
      // Membre actif du même foyer : déjà visible de l'admin, rien à créer.
      if (member && member.password_hash !== null) return { kind: 'exists' as const, user: member };
      const saved = member
        ? await client.query<UserRow>('UPDATE app_user SET display_name = $2, role = $3 WHERE id = $1 RETURNING *', [
            member.id,
            body.displayName,
            body.role,
          ])
        : await client.query<UserRow>(
            `INSERT INTO app_user (household_id, username, pending_email, display_name, role, locale)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [householdId, app.mode === 'standalone' ? randomUsername() : null, body.email, body.displayName, body.role, locale],
          );
      const user = saved.rows[0] as UserRow;
      const other = await client.query<UserRow>('SELECT * FROM app_user WHERE lower(email) = $1 AND id <> $2', [address, user.id]);
      const account = other.rows[0];
      if (!account) return { kind: 'created' as const, user };
      // Compte actif d'un autre espace : il pourra rejoindre celui-ci en quittant le sien (#139).
      const active = account.password_hash !== null && account.disabled_at === null && !account.signup_pending;
      return active ? { kind: 'join' as const, user, account } : { kind: 'exists' as const, user };
    });
  }

  app.post<{ Body: NewMember }>(
    '/users',
    {
      config: { rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['access', 'displayName', 'role'],
          properties: {
            access: { enum: ['invitation', 'temporary_password'] },
            username: Username,
            email: Email,
            displayName: Name,
            role: Role,
          },
          if: { properties: { access: { const: 'invitation' } } },
          then: { required: ['email'], properties: { username: false } },
          else: { required: ['username'] },
        },
      },
    },
    async (request, reply) => {
      requireAdmin(request);
      const body = request.body;
      const householdId = householdOf(request);
      if (body.access === 'invitation') {
        if (!app.mail) throw new ApiError(409, 'mail_disabled');
        // Un nouveau membre reçoit la langue de l'admin qui l'ajoute (#83) ; il peut la changer.
        const outcome = await invite(householdId, body, request.session?.user.locale ?? null);
        await opts.onInvite?.({ ...outcome, address: body.email });
        return reply.code(202).send({ status: 'accepted' });
      }
      assertSelfhost(app.mode);
      const temporaryPassword = groupedSecret();
      const passwordHash = await hashPassword(temporaryPassword);
      const created = await transaction(db, async (client) => {
        await getHousehold(client, householdId, true);
        await assertBelow(client, 'members', LIMITS.members, 'SELECT count(*)::int AS n FROM app_user WHERE household_id = $1', [householdId]);
        const { rows } = await client.query<UserRow>(
          `INSERT INTO app_user (household_id, username, email, display_name, password_hash, role, must_change_password, locale)
           VALUES ($1, $2, $3, $4, $5, $6, true, $7) RETURNING *`,
          [householdId, body.username, body.email ?? null, body.displayName, passwordHash, body.role, request.session?.user.locale ?? null],
        );
        return rows[0] as UserRow;
      }).catch(taken);
      // Même règle qu'au premier lancement : mails réglés, le lien de confirmation part aussitôt.
      if (created.email) app.mail?.confirmEmail(created.id);
      return reply.code(201).send({ user: toUser(created, app.mode), temporaryPassword });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/users/:id/temporary-password',
    { config: { rateLimit: opts.rateLimit }, schema: { params: IdParams } },
    async (request) => {
      requireAdmin(request);
      assertSelfhost(app.mode);
      const session = request.session;
      if (!session) throw unauthorized();
      const { id } = request.params;
      if (id === session.user.id) throw new ApiError(409, 'own_account');
      const temporaryPassword = groupedSecret();
      const passwordHash = await hashPassword(temporaryPassword);
      await transaction(db, async (client) => {
        // L'auteur est-il encore connecté, dans cet espace et admin, une fois les verrous pris ?
        const { actor } = await lockActor(client, session);
        if (actor.role !== 'admin') throw forbidden();
        // Compte d'un autre foyer : comme un compte inconnu.
        const { rowCount } = await client.query(
          `UPDATE app_user SET password_hash = $3, must_change_password = true
           WHERE id = $1 AND household_id = $2`,
          [id, householdOf(request), passwordHash],
        );
        if (rowCount === 0) throw notFound();
        await revokeAccess(client, id);
        await client.query('DELETE FROM email_token WHERE user_id = $1', [id]);
      });
      return { temporaryPassword };
    },
  );

  app.patch<{
    Params: { id: string };
    Body: { username?: string; displayName?: string; role?: 'admin' | 'user'; disabled?: boolean };
  }>(
    '/users/:id',
    {
      schema: {
        params: IdParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: { username: Username, displayName: Name, role: Role, disabled: { type: 'boolean' } },
        },
      },
    },
    async (request) => {
      requireAdmin(request);
      const { id } = request.params;
      const body = request.body;
      if (body.username !== undefined) assertSelfhost(app.mode);
      const session = request.session;
      if (!session) throw unauthorized();
      const householdId = householdOf(request);
      const user = await transaction(db, async (client) => {
        // Mêmes verrous que la suppression d'un compte, limités au foyer concerné. Une fois pris,
        // l'auteur est-il encore connecté, dans cet espace et admin ?
        const { actor } = await lockActor(client, session);
        if (actor.role !== 'admin') throw forbidden();
        // Compte d'un autre foyer : comme un compte inconnu.
        const { rows } = await client.query<UserRow>('SELECT * FROM app_user WHERE id = $1 AND household_id = $2', [
          id,
          householdId,
        ]);
        const current = rows[0];
        if (!current) throw notFound();
        const wasActiveAdmin =
          current.role === 'admin' && current.disabled_at === null && current.password_hash !== null;
        const staysActiveAdmin =
          (body.role ?? current.role) === 'admin' && (body.disabled ?? current.disabled_at !== null) === false;
        if (wasActiveAdmin && !staysActiveAdmin) await assertAnotherActiveAdmin(client, householdId, id);

        const updated = await client.query<UserRow>(
          `UPDATE app_user SET
             display_name = COALESCE($2, display_name),
             role = COALESCE($3, role),
             username = COALESCE($5, username),
             disabled_at = CASE WHEN $4::boolean IS NULL THEN disabled_at
                                WHEN $4 THEN COALESCE(disabled_at, now()) ELSE NULL END
           WHERE id = $1 RETURNING *`,
          [id, body.displayName ?? null, body.role ?? null, body.disabled ?? null, body.username ?? null],
        );
        // Désactiver un compte révoque ses sessions.
        if (body.disabled === true) await revokeAccess(client, id);
        return updated.rows[0] as UserRow;
      }).catch(taken);
      return toUser(user, app.mode);
    },
  );
};
