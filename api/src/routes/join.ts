import type { FastifyPluginAsync } from 'fastify';
import { hashToken } from '../auth.ts';
import { transaction } from '../db.ts';
import { ApiError, unauthorized } from '../problem.ts';
import { consumeToken, peekToken } from '../tokens.ts';
import { sameEmail, toUser, type UserRow } from '../users.ts';

export interface JoinOptions {
  rateLimit: { max: number; timeWindow: string | number };
}

/**
 * Ce que coûte le départ de son espace actuel :
 * - leave : on le quitte, il garde ses autres membres et ses données ;
 * - delete_household : aucun autre membre (les invitations en attente ne comptent pas), l'espace
 *   est supprimé avec toutes ses données, comme à la suppression du dernier compte (#112) ;
 * - last_admin : d'autres membres restent sans admin actif ; refusé tant qu'un autre n'est pas nommé.
 */
export type JoinOutcome = 'leave' | 'delete_household' | 'last_admin';

type Client = Parameters<typeof peekToken>[0];

/** Compte en attente désigné par le lien, si ce compte-ci peut s'en servir. */
async function invitedBy(client: Client, token: string, account: UserRow): Promise<UserRow> {
  const link = await peekToken(client, token, ['invite']);
  if (!link) throw new ApiError(422, 'invalid_token');
  const { rows } = await client.query<UserRow>(
    'SELECT * FROM app_user WHERE id = $1 AND password_hash IS NULL AND disabled_at IS NULL',
    [link.user_id],
  );
  const invited = rows[0];
  if (!invited || !sameEmail(invited.pending_email, link.email)) throw new ApiError(422, 'invalid_token');
  // Le lien ne prouve que l'adresse à laquelle il est parti : seul le compte qui la tient l'utilise.
  if (!sameEmail(account.email, link.email)) throw new ApiError(409, 'wrong_account');
  if (account.household_id === invited.household_id) throw new ApiError(409, 'already_member');
  return invited;
}

async function outcomeOf(client: Client, account: UserRow): Promise<JoinOutcome> {
  const { rows } = await client.query<{ others: number; admins: number }>(
    `SELECT count(*)::int AS others,
       count(*) FILTER (WHERE role = 'admin' AND disabled_at IS NULL)::int AS admins
     FROM app_user WHERE household_id = $1 AND id <> $2 AND password_hash IS NOT NULL`,
    [account.household_id, account.id],
  );
  const { others = 0, admins = 0 } = rows[0] ?? {};
  if (others === 0) return 'delete_household';
  return account.role === 'admin' && admins === 0 ? 'last_admin' : 'leave';
}

const Token = { type: 'string', minLength: 1, maxLength: 200 };

/**
 * Invitation d'une adresse qui a déjà un compte dans un autre espace (#139) : le compte rejoint
 * l'espace qui l'invite et quitte le sien. Un compte n'a qu'un espace ; plusieurs espaces par compte
 * viendront plus tard. Il faut être connecté à ce compte : le lien seul ne suffit pas.
 */
export const joinRoutes: FastifyPluginAsync<JoinOptions> = async (app, opts) => {
  const { db } = app;

  // Aperçu avant confirmation : rien n'est consommé ni modifié. POST : le jeton ne passe pas dans l'URL.
  app.post<{ Body: { token: string } }>(
    '/auth/join/preview',
    {
      config: { rateLimit: opts.rateLimit },
      schema: { body: { type: 'object', additionalProperties: false, required: ['token'], properties: { token: Token } } },
    },
    async (request) => {
      if (!request.session) throw unauthorized();
      const account = request.session.user;
      const invited = await invitedBy(db, request.body.token, account);
      const outcome = await outcomeOf(db, account);
      const { rows } = await db.query<{ joined: string; current: string; incomes: number }>(
        `SELECT
           (SELECT name FROM household WHERE id = $1) AS joined,
           (SELECT name FROM household WHERE id = $2) AS current,
           (SELECT count(*)::int FROM recurring_entry WHERE household_id = $2 AND user_id = $3) AS incomes`,
        [invited.household_id, account.household_id, account.id],
      );
      return {
        householdName: rows[0]?.joined ?? '',
        currentHouseholdName: rows[0]?.current ?? '',
        role: invited.role,
        outcome,
        // Revenus dont le compte est le bénéficiaire dans son espace actuel : supprimés au départ.
        removedIncomes: outcome === 'delete_household' ? 0 : (rows[0]?.incomes ?? 0),
      };
    },
  );

  app.post<{ Body: { token: string; deleteHousehold?: boolean } }>(
    '/auth/join',
    {
      config: { rateLimit: opts.rateLimit },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['token'],
          properties: { token: Token, deleteHousehold: { type: 'boolean' } },
        },
      },
    },
    async (request) => {
      const session = request.session;
      if (!session) throw unauthorized();
      const user = await transaction(db, async (client) => {
        // Avant les verrous, seulement de quoi les choisir : l'espace de la session et celui du lien.
        const from = session.user.household_id;
        const { rows: target } = await client.query<{ id: string; household_id: string }>(
          `SELECT u.id, u.household_id FROM email_token t JOIN app_user u ON u.id = t.user_id
           WHERE t.token_hash = $1 AND t.purpose = 'invite'`,
          [hashToken(request.body.token)],
        );
        if (!target[0]) throw new ApiError(422, 'invalid_token');
        const { id: invitedId, household_id: to } = target[0];
        // Ordre commun à toute l'API : espaces, puis comptes, puis session ; par id dans chaque table.
        // Deux départs croisés ne se bloquent pas, et aucun ne peut laisser un espace sans admin.
        await client.query('SELECT id FROM household WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[from, to]]);
        // Tous les comptes de l'espace quitté : une invitation qu'on y accepte au même moment ne prend
        // pas le verrou de l'espace ; ici, elle est comptée, ou elle attend la fin du départ.
        const { rows: accounts } = await client.query<UserRow>(
          'SELECT * FROM app_user WHERE id = ANY($1::uuid[]) OR household_id = $2 ORDER BY id FOR UPDATE',
          [[session.user.id, invitedId], from],
        );
        // À partir d'ici, rien de ce qui a été lu avant les verrous ne sert sans être revérifié.
        const account = accounts.find((row) => row.id === session.user.id && row.disabled_at === null);
        const { rowCount: open } = await client.query(
          'SELECT 1 FROM session WHERE id = $1 AND user_id = $2 AND expires_at > clock_timestamp() FOR UPDATE',
          [session.id, session.user.id],
        );
        if (!account || !open) throw unauthorized();
        const invited = await invitedBy(client, request.body.token, account);
        // Le compte a changé d'espace depuis la demande : la confirmation visait l'ancien, et le
        // nouveau n'est pas verrouillé. Même réponse que sans confirmation : refaire l'aperçu.
        if (account.household_id !== from) throw new ApiError(409, 'household_deletion_required');
        const outcome = await outcomeOf(client, account);
        if (outcome === 'last_admin') throw new ApiError(409, 'last_admin');
        // Supprimer un espace et ses données se confirme explicitement, même si l'aperçu disait autre chose.
        if (outcome === 'delete_household' && request.body.deleteHousehold !== true) {
          throw new ApiError(409, 'household_deletion_required');
        }
        const used = await consumeToken(client, request.body.token, ['invite']);
        if (!used || used.user_id !== invited.id) throw new ApiError(422, 'invalid_token');

        // Revenus dont ce compte est le bénéficiaire dans l'espace quitté : supprimés, comme au départ d'un membre (#112).
        await client.query('DELETE FROM recurring_entry WHERE household_id = $1 AND user_id = $2', [from, account.id]);
        const { rows: moved } = await client.query<UserRow>(
          'UPDATE app_user SET household_id = $2, role = $3 WHERE id = $1 RETURNING *',
          [account.id, to, invited.role],
        );
        // Ce qui visait le compte invité (revenus déjà saisis à son nom) passe au compte qui arrive.
        await client.query('UPDATE recurring_entry SET user_id = $2 WHERE household_id = $3 AND user_id = $1', [
          invited.id,
          account.id,
          to,
        ]);
        await client.query('DELETE FROM app_user WHERE id = $1', [invited.id]);
        // Les autres accès (sessions, jetons personnels) visaient l'ancien espace : fermés.
        await client.query('DELETE FROM session WHERE user_id = $1 AND id <> $2', [account.id, session.id]);
        await client.query('DELETE FROM api_token WHERE user_id = $1', [account.id]);
        if (outcome === 'delete_household') {
          // Ne restent que des invitations en attente : elles partent avec l'espace.
          await client.query('DELETE FROM session WHERE user_id IN (SELECT id FROM app_user WHERE household_id = $1)', [from]);
          await client.query('DELETE FROM household WHERE id = $1', [from]);
        }
        return moved[0] as UserRow;
      });
      return { user: toUser(user, app.mode) };
    },
  );
};
