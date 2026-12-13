// Tests sur une vraie base PostgreSQL : DATABASE_URL obligatoire, base effacée à chaque fichier.
import { buildApp, type AppOptions } from '../src/app.ts';
import { createDb, type Db } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';
import { MemoryMailer } from '../src/mail/mailer.ts';
import { MailService } from '../src/mail/service.ts';

export const PASSWORD = 'mot de passe solide';

if (!process.env.DATABASE_URL) {
  throw new Error(
    'DATABASE_URL absente : les tests de l’API ont besoin d’une base PostgreSQL jetable ' +
      '(exemple : postgres://kalende@127.0.0.1:5432/kalende_test). Ils effacent son contenu.',
  );
}

/** Base vide, migrations appliquées. */
export async function freshDb(): Promise<Db> {
  const db = createDb(process.env.DATABASE_URL);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(db);
  return db;
}

export const SECRET = 'secret-de-test-de-32-caracteres-au-moins';
export const PUBLIC_URL = 'https://app.exemple.test';
export const FIXTURE_MAILS = new URL('./fixtures/mails/', import.meta.url);

/**
 * Application de test : inscription ouverte, mails capturés en mémoire (`app.mailer.sent`)
 * avec les modèles de test, même clé et même adresse publique partout.
 */
export async function testApp(options: Partial<AppOptions> = {}) {
  const db = options.db ?? (await freshDb());
  const mailer = new MemoryMailer();
  const mail =
    options.mail === undefined
      ? new MailService({ db, mailer, secret: SECRET, publicUrl: PUBLIC_URL, templatesDir: FIXTURE_MAILS })
      : options.mail;
  // Par défaut le service, inscription ouverte ; chez soi : { mode: 'standalone', signupOpen: false }.
  const app = await buildApp({ mode: 'multi', signupOpen: true, secret: SECRET, ...options, mail, db });
  app.addHook('onClose', () => db.end());
  return Object.assign(app, { mailer });
}

type App = Awaited<ReturnType<typeof testApp>>;
export type Auth = { authorization: string };

export const signupBody = {
  email: 'admin@exemple.test',
  password: PASSWORD,
  displayName: 'Admin',
  householdName: 'Maison',
  currency: 'EUR',
  timezone: 'Europe/Paris',
};

export async function login(app: App, email: string, password = PASSWORD): Promise<Auth> {
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: email, password } });
  if (response.statusCode !== 201) throw new Error(`login ${email} : ${response.statusCode} ${response.body}`);
  return { authorization: `Bearer ${response.json().token}` };
}

/**
 * Inscrit un foyer et son admin, valide l'adresse directement en base (la validation par mail
 * est testée à part) et ouvre sa session.
 */
export async function setupAdmin(app: App, email = signupBody.email, householdName = 'Maison'): Promise<Auth> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/signup',
    payload: { ...signupBody, email, householdName },
  });
  if (response.statusCode !== 202) throw new Error(`signup : ${response.statusCode} ${response.body}`);
  await app.db.query(
    'UPDATE app_user SET email_verified_at = now(), signup_pending = false WHERE lower(email) = lower($1)',
    [email],
  );
  return login(app, email);
}

/**
 * Crée un membre non admin, validé, dans le foyer de `member` (par défaut le premier foyer créé),
 * directement en base, et ouvre sa session. Adresse : `<nom>@exemple.test`.
 */
export async function createUser(app: App, name = 'alex', member?: Auth): Promise<Auth> {
  const { hashPassword } = await import('../src/auth.ts');
  const householdId = member
    ? (
        await app.db.query(
          `SELECT u.household_id FROM session s JOIN app_user u ON u.id = s.user_id
           WHERE s.token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`,
          [member.authorization.slice(7)],
        )
      ).rows[0].household_id
    : (await app.db.query('SELECT id FROM household ORDER BY created_at LIMIT 1')).rows[0].id;
  const email = `${name}@exemple.test`;
  await app.db.query(
    `INSERT INTO app_user (household_id, email, email_verified_at, display_name, password_hash, role)
     VALUES ($1, $2, now(), $3, $4, 'user')`,
    [householdId, email, name, await hashPassword(PASSWORD)],
  );
  return login(app, email);
}

/** Début d'un vrai PNG : suffit à detectIconType. */
export const PNG_HEADER = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);

/** Corps d'erreur sans son identifiant de requête (#56), propre à chaque requête : pour comparer deux refus. */
export const problemBody = (body: string) => body.replace(/"requestId":"[0-9a-f]{16}",?/, '');
