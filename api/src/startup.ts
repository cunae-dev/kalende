// Préparation de la base au démarrage du serveur et des commandes.
import type { Db } from './db.ts';
import { migrate } from './migrate.ts';
import { assertSignupAllowed, normalizeMode, parseMode, type Mode } from './mode.ts';
import { fillUsernames } from './usernames.ts';
import { assertDemoDatabase, markDemoDatabase } from './demo.ts';

async function hasTable(db: Db, name: string): Promise<boolean> {
  const { rows } = await db.query<{ found: boolean }>('SELECT to_regclass($1) IS NOT NULL AS found', [name]);
  return rows[0]?.found === true;
}

/**
 * Mode noté au premier démarrage 0.4 ; null sur une base qui ne l'a pas encore. Une base 0.4 garde
 * l'ancien nom (service, selfhost) jusqu'à la migration 012 : il est lu sous le nouveau.
 */
async function recordedMode(db: Db): Promise<Mode | null> {
  if (!(await hasTable(db, 'instance'))) return null;
  const { rows } = await db.query<{ mode: string }>('SELECT mode FROM instance');
  return rows[0] ? normalizeMode(rows[0].mode) : null;
}

/**
 * Vrai pour une base passée par la 0.3 ou plus, avec au moins un compte.
 * Une base neuve ou venue de la 0.2 n'est pas concernée.
 */
async function isPopulated03(db: Db): Promise<boolean> {
  if (!(await hasTable(db, 'schema_migration'))) return false;
  const applied = await db.query("SELECT 1 FROM schema_migration WHERE name = '002_multi_foyer.sql'");
  if (applied.rows.length === 0) return false;
  return (await db.query('SELECT 1 FROM app_user LIMIT 1')).rows.length > 0;
}

const mismatch = (asked: Mode, kept: Mode) =>
  `KALENDE_MODE=${asked} refusé : cette base est enregistrée en mode ${kept}, et le mode d'une base ne change pas. ` +
  `Retirer la variable ou indiquer KALENDE_MODE=${kept}.`;

/**
 * Choisit le mode, migre la base, note le mode et, en standalone, donne un pseudo aux comptes qui
 * n'en ont pas. Tous les refus tombent avant la moindre écriture :
 * - KALENDE_MODE différente du mode noté ;
 * - base 0.3 sans mode noté ni KALENDE_MODE, pour qu'elle ne change pas de mode en silence ;
 * - KALENDE_SIGNUP=open hors du mode multi ;
 * - KALENDE_DEMO=on sur une base qui n'est pas une démo, ou l'inverse (#65).
 */
export async function prepareDatabase(db: Db, rawMode: string | undefined, signupOpen = false, demo = false): Promise<Mode> {
  if (demo && signupOpen) throw new Error('KALENDE_DEMO=on refusé avec KALENDE_SIGNUP=open : la démo n’a qu’un compte. Rien n’a été modifié.');
  await assertDemoDatabase(db, demo);
  const asked = (rawMode ?? '').trim() === '' ? null : parseMode(rawMode);
  const recorded = await recordedMode(db);
  if (recorded && asked && asked !== recorded) {
    throw new Error(`${mismatch(asked, recorded)} Rien n’a été modifié.`);
  }
  if (!recorded && !asked && (await isPopulated03(db))) {
    throw new Error(
      'KALENDE_MODE absente sur une base 0.3 existante : indiquer KALENDE_MODE=multi (connexion par adresse mail, ' +
        'comme en 0.3) ou KALENDE_MODE=standalone (un seul espace, connexion par pseudo). Rien n’a été modifié.',
    );
  }
  const mode = recorded ?? asked ?? 'standalone';
  assertSignupAllowed(mode, signupOpen);
  await migrate(db);
  // Noté une seule fois. Deux premiers démarrages simultanés et différents : le second est refusé.
  await db.query('INSERT INTO instance (mode) VALUES ($1) ON CONFLICT (only_row) DO NOTHING', [mode]);
  const kept = (await recordedMode(db)) as Mode;
  if (kept !== mode) throw new Error(mismatch(mode, kept));
  if (mode === 'standalone') await fillUsernames(db);
  if (demo) await markDemoDatabase(db);
  return mode;
}
