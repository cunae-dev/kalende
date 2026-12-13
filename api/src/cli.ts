// Commandes d'administration du serveur : node api/dist/cli.js <commande> …
// Exemple : node api/dist/cli.js set-email ninon -   (adresse lue sur l'entrée standard)
// Aucune commande ne lit le contenu financier d'un foyer (#55). Chaque écriture ajoute une ligne de
// journal JSON sur la sortie d'erreur : action et identifiant interne du compte, sans donnée personnelle.
import {
  auditLine,
  createHousehold,
  disableUser,
  enableUser,
  listUsers,
  renewInvitation,
  resendMail,
  resetPassword,
  revokeSessions,
  serviceStats,
  setEmail,
  setRole,
  showUser,
} from './admin.ts';
import { createDb, type Db } from './db.ts';
import { parseMailConfig, parsePublicOrigin } from './mail/config.ts';
import { trimTrailingSlashes } from './text.ts';
import { SmtpMailer } from './mail/mailer.ts';
import { MailService } from './mail/service.ts';
import type { Mode } from './mode.ts';
import { purge } from './purge.ts';
import { prepareDatabase } from './startup.ts';
import { aliasWarning, parseModeValue } from './mode.ts';
import { parseDemo, resetDemo } from './demo.ts';

const USAGE = `Usage : node api/dist/cli.js <commande>
  <compte> = pseudo ou adresse ; « - » le lit sur l'entrée standard (absent de l'historique du shell)

  stats                                  espaces, comptes par état, sessions, mails des dernières 24 h
  list-users
  household create <nom> <adresse | ->   nouvel espace et son admin en attente, lien d'invitation
                                         7 jours (multi ; KALENDE_PUBLIC_URL obligatoire)
  invitation renew <adresse | ->         nouveau lien pour une invitation en attente (multi)
  user show <compte>                     état du compte, sans son contenu
  user disable <compte>                  désactive et ferme ses sessions
  user enable <compte>                   réactive (= enable-user)
  user resend <compte>                   renvoie validation, confirmation ou mot de passe oublié
  sessions revoke <compte>               ferme toutes ses sessions
  reset-password <compte>                mot de passe provisoire (mode standalone)
  enable-user <compte>
  set-role <compte> <admin | user>
  set-email <compte> <adresse | ->
  purge                                  nettoyage immédiat (sessions et jetons expirés, inscriptions
                                         jamais validées depuis 7 jours)
  demo-reset                             démo seulement (KALENDE_DEMO=on) : efface tout et
                                         recrée les comptes et les données d'exemple

Code de sortie : 0 si tout va bien, 1 en cas d'erreur, 2 pour une commande mal écrite.`;

async function readStdin(): Promise<string> {
  let data = '';
  for await (const chunk of process.stdin) data += String(chunk);
  return data.trim();
}

/** « - » : valeur lue sur l'entrée standard (une seule fois par commande). */
const value = async (arg: string) => (arg === '-' ? readStdin() : arg);
const audit = (action: string, id: string | null, detail?: Record<string, string | number>) => console.error(auditLine(action, id, detail));

type Context = { db: Db; mode: Mode; mail: () => MailService | null };
type Command = { args: number; run: (ctx: Context, args: string[]) => Promise<string> };

/** Adresse publique du web, obligatoire pour rendre un lien utilisable. */
function publicOrigin(): string {
  const origin = parsePublicOrigin(trimTrailingSlashes((process.env.KALENDE_PUBLIC_URL ?? '').trim()));
  if (!origin) throw new Error('KALENDE_PUBLIC_URL absente ou invalide : adresse du web, ex. https://app.kalende.fr.');
  return origin;
}

const invitationLink = (token: string, origin: string) => `${origin}/reinitialiser?token=${encodeURIComponent(token)}`;

const COMMANDS: Record<string, Command> = {
  stats: { args: 0, run: async ({ db }) => (await serviceStats(db)).join('\n') },
  'user show': { args: 1, run: async ({ db }, [who = '']) => (await showUser(db, await value(who))).join('\n') },
  'user disable': {
    args: 1,
    run: async ({ db }, [who = '']) => {
      const { id, sessions, tokens } = await disableUser(db, await value(who));
      audit('user.disable', id, { sessions, tokens });
      return `Compte désactivé, ${sessions} session(s) et ${tokens} jeton(s) fermé(s).`;
    },
  },
  'user enable': {
    args: 1,
    run: async ({ db }, [who = '']) => {
      const id = await enableUser(db, await value(who));
      audit('user.enable', id);
      return 'Compte réactivé.';
    },
  },
  'user resend': {
    args: 1,
    run: async ({ db, mode, mail }, [who = '']) => {
      const { id, kind } = await resendMail(db, mode, await value(who), mail());
      audit('user.resend', id, { mail: kind });
      return `Mail « ${kind} » demandé (au plus 3 mails par heure et par adresse ; un refus est écrit au journal du serveur).`;
    },
  },
  'sessions revoke': {
    args: 1,
    run: async ({ db }, [who = '']) => {
      const { id, sessions, tokens } = await revokeSessions(db, await value(who));
      audit('sessions.revoke', id, { sessions, tokens });
      return `${sessions} session(s) et ${tokens} jeton(s) fermé(s).`;
    },
  },
  purge: {
    args: 0,
    run: async ({ db }) => {
      const counts = await purge(db);
      audit('purge', null, { ...counts });
      return Object.entries(counts).map(([key, n]) => `${key}\t${n}`).join('\n');
    },
  },
  'demo-reset': {
    args: 0,
    run: async ({ db, mode }) => {
      const created = await resetDemo(db, mode);
      audit('demo.reset', null, { entries: created });
      return `Démo remise à zéro : ${created} abonnements et revenus d'exemple.`;
    },
  },
  'list-users': { args: 0, run: async ({ db }) => (await listUsers(db)).join('\n') },
  'household create': {
    args: 2,
    run: async ({ db, mode }, [name = '', email = '']) => {
      // Adresse publique vérifiée avant d'écrire : un foyer sans lien utilisable ne sert à rien.
      const origin = publicOrigin();
      const { householdId, userId, token } = await createHousehold(
        db,
        mode,
        name,
        await value(email),
        process.env.KALENDE_SECRET ?? '',
      );
      audit('household.create', householdId, { admin: userId });
      return [
        `Espace « ${name.trim()} » créé, avec son admin en attente.`,
        `Lien d'invitation (usage unique, 7 jours) :`,
        invitationLink(token, origin),
        'À transmettre par un canal sûr : il permet de choisir le mot de passe.',
      ].join('\n');
    },
  },
  'invitation renew': {
    args: 1,
    run: async ({ db, mode }, [email = '']) => {
      const origin = publicOrigin();
      const { userId, token } = await renewInvitation(
        db,
        mode,
        await value(email),
        process.env.KALENDE_SECRET ?? '',
      );
      audit('invitation.renew', userId);
      return [
        `Nouveau lien d'invitation (usage unique, 7 jours) ; l'ancien ne marche plus :`,
        invitationLink(token, origin),
      ].join('\n');
    },
  },
  'reset-password': {
    args: 1,
    run: async ({ db, mode }, [who = '']) => {
      const { id, password } = await resetPassword(db, mode, await value(who));
      audit('user.reset-password', id);
      return `Mot de passe provisoire, affiché une seule fois : ${password}\nLa personne devra le remplacer à sa prochaine connexion.`;
    },
  },
  'enable-user': {
    args: 1,
    run: async ({ db }, [who = '']) => {
      const id = await enableUser(db, await value(who));
      audit('user.enable', id);
      return 'Compte réactivé.';
    },
  },
  'set-role': {
    args: 2,
    run: async ({ db }, [who = '', role = '']) => {
      const id = await setRole(db, await value(who), role);
      audit('user.set-role', id, { role });
      return 'Rôle changé.';
    },
  },
  'set-email': {
    args: 2,
    run: async ({ db }, [who = '', email = '']) => {
      const id = await setEmail(db, who, await value(email));
      audit('user.set-email', id);
      return `Adresse attribuée au compte « ${who} ».`;
    },
  },
};

// Commandes en deux mots (user show, sessions revoke…) ou en un seul.
const argv = process.argv.slice(2);
const twoWords = argv.length >= 2 ? `${argv[0]} ${argv[1]}` : '';
const name = Object.hasOwn(COMMANDS, twoWords) ? twoWords : (argv[0] ?? '');
const args = argv.slice(name.split(' ').length);
const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
if (!command || args.length !== command.args) {
  console.error(USAGE);
  process.exit(2);
}

const db = createDb(process.env.DATABASE_URL);
let mailer: SmtpMailer | null = null;
try {
  const mode = await prepareDatabase(db, process.env.KALENDE_MODE, false, parseDemo(process.env.KALENDE_DEMO));
  const warning = aliasWarning(parseModeValue(process.env.KALENDE_MODE));
  if (warning) console.error(warning);
  // Mails : seulement pour la commande qui en envoie, avec les réglages du serveur.
  const mail = () => {
    const config = parseMailConfig(process.env, false);
    if (!config?.smtp) return null;
    mailer = new SmtpMailer(config.smtp);
    return new MailService({ db, mailer, secret: config.secret, publicUrl: config.publicUrl });
  };
  console.log(await command.run({ db, mode, mail }, args));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  (mailer as SmtpMailer | null)?.close();
  await db.end();
}
