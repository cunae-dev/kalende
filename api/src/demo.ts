// Mode démo (#65) : une instance publique à essayer, avec un compte connu de tous et des données
// fictives, remises à zéro par la commande `demo-reset`. Désactivé par défaut.
import type pg from 'pg';
import { hashPassword } from './auth.ts';
import { transaction, type Db } from './db.ts';
import { DEFAULTS, seedReferences } from './defaults.ts';
import type { Locale } from './locale.ts';
import type { Mode } from './mode.ts';
import { convertible, loadRates } from './rates.ts';

/**
 * Identifiants publics de la démo, affichés par l'app (GET /meta). Un compte par langue (#88), avec
 * le même mot de passe : l'app choisit celui de la langue de l'écran.
 */
export const DEMO_USERNAME = 'demo';
export const DEMO_EMAIL = 'demo@demo.kalende.fr';
export const DEMO_USERNAME_EN = 'demo-en';
export const DEMO_EMAIL_EN = 'demo-en@demo.kalende.fr';
// Mot de passe public, affiché à tous les visiteurs de la démo : ce n'est pas un secret. NOSONAR
export const DEMO_PASSWORD = 'demo-kalende'; // NOSONAR : identifiant public de la démo, voulu (#65, #88)

/** Clé arbitraire : deux remises à zéro ne se croisent pas. */
const DEMO_LOCK = 4_217_000_003;

/** Lit KALENDE_DEMO : vide ou `off` = désactivé ; `on` = démo. */
export function parseDemo(value: string | undefined): boolean {
  const raw = (value ?? '').trim();
  if (raw === '' || raw === 'off') return false;
  if (raw === 'on') return true;
  throw new Error(`KALENDE_DEMO=${raw} refusé : on ou off.`);
}

/**
 * Identifiants de connexion de la démo : l'adresse en multi, le pseudo en standalone.
 * `identifier` est le compte français (0.5) ; `accounts` donne celui de chaque langue.
 */
export const demoCredentials = (mode: Mode) => ({
  identifier: mode === 'multi' ? DEMO_EMAIL : DEMO_USERNAME,
  password: DEMO_PASSWORD,
  accounts: {
    fr: { identifier: mode === 'multi' ? DEMO_EMAIL : DEMO_USERNAME },
    en: { identifier: mode === 'multi' ? DEMO_EMAIL_EN : DEMO_USERNAME_EN },
  },
});

async function columnExists(db: Pick<Db, 'query'>, table: string, column: string): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2',
    [table, column],
  );
  return rows.length > 0;
}

/** Base marquée démo ? Faux pour une base d'avant cette marque. */
export async function isDemoDatabase(db: Pick<Db, 'query'>): Promise<boolean> {
  if (!(await columnExists(db, 'instance', 'demo'))) return false;
  const { rows } = await db.query<{ demo: boolean }>('SELECT demo FROM instance');
  return rows[0]?.demo === true;
}

async function hasAccounts(db: Pick<Db, 'query'>): Promise<boolean> {
  const { rows } = await db.query<{ found: boolean }>("SELECT to_regclass('app_user') IS NOT NULL AS found");
  if (!rows[0]?.found) return false;
  return (await db.query('SELECT 1 FROM app_user LIMIT 1')).rows.length > 0;
}

/**
 * Refus avant toute écriture :
 * - KALENDE_DEMO=on sur une base qui a des comptes sans être une démo (la remise à zéro effacerait tout) ;
 * - une base de démo démarrée sans KALENDE_DEMO=on (ses blocages ne s'appliqueraient plus).
 */
export async function assertDemoDatabase(db: Db, demo: boolean): Promise<void> {
  const marked = await isDemoDatabase(db);
  if (demo && !marked && (await hasAccounts(db))) {
    throw new Error(
      'KALENDE_DEMO=on refusé : cette base a des comptes et n’est pas une base de démonstration. ' +
        'La démo demande une base à elle. Rien n’a été modifié.',
    );
  }
  if (!demo && marked) {
    throw new Error('Base de démonstration : démarrer avec KALENDE_DEMO=on. Rien n’a été modifié.');
  }
}

/** Marque la base comme démo (après les migrations). */
export async function markDemoDatabase(db: Db): Promise<void> {
  await db.query('UPDATE instance SET demo = true');
}

const DAY_MS = 86_400_000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
/** Jour `day` du mois décalé de `months` par rapport à `today` (jour borné à 28). */
const monthDay = (today: Date, months: number, day: number) =>
  iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + months, Math.min(day, 28))));

interface SampleEntry {
  direction: 'expense' | 'income';
  name: string;
  amountCents: number;
  cycleUnit: 'week' | 'month' | 'year';
  anchorDate: string;
  category?: string;
  paymentMethod?: string;
  incomeType?: string;
  beneficiaryName?: string;
  forDemoUser?: boolean;
  currency?: string;
  endDate?: string;
  /** Changement de prix : [date d'effet, nouveau montant]. */
  revision?: [string, number];
}

/** Données d'exemple, toutes fictives, datées autour d'aujourd'hui pour paraître à jour. */
function sampleEntries(today: Date, otherCurrency: string | null): SampleEntry[] {
  const m = (months: number, day: number) => monthDay(today, months, day);
  return [
    { direction: 'expense', name: 'Streaming vidéo', amountCents: 1199, cycleUnit: 'month', anchorDate: m(-8, 5), category: 'Streaming', paymentMethod: 'Carte bancaire', revision: [m(-2, 5), 1349] },
    { direction: 'expense', name: 'Musique en ligne', amountCents: 1099, cycleUnit: 'month', anchorDate: m(-14, 12), category: 'Streaming', paymentMethod: 'Carte bancaire' },
    { direction: 'expense', name: 'Box internet', amountCents: 2999, cycleUnit: 'month', anchorDate: m(-20, 3), category: 'Internet', paymentMethod: 'Prélèvement SEPA' },
    { direction: 'expense', name: 'Forfait mobile', amountCents: 999, cycleUnit: 'month', anchorDate: m(-6, 20), category: 'Mobile', paymentMethod: 'Prélèvement SEPA' },
    { direction: 'expense', name: 'Électricité', amountCents: 8400, cycleUnit: 'month', anchorDate: m(-11, 8), category: 'Électricité', paymentMethod: 'Prélèvement SEPA' },
    { direction: 'expense', name: 'Loyer', amountCents: 72_000, cycleUnit: 'month', anchorDate: m(-18, 1), category: 'Loyer', paymentMethod: 'Virement SEPA' },
    { direction: 'expense', name: 'Assurance habitation', amountCents: 16_800, cycleUnit: 'year', anchorDate: m(-5, 15), category: 'Assurance', paymentMethod: 'Prélèvement SEPA' },
    { direction: 'expense', name: 'Salle de sport', amountCents: 3490, cycleUnit: 'month', anchorDate: m(-3, 10), category: 'Sport', paymentMethod: 'Carte bancaire' },
    { direction: 'expense', name: 'Stockage en ligne', amountCents: 299, cycleUnit: 'month', anchorDate: m(-9, 17), category: 'Logiciels', paymentMethod: 'PayPal' },
    { direction: 'expense', name: 'Logiciel de retouche photo', amountCents: 1199, cycleUnit: 'month', anchorDate: m(-4, 22), category: 'Logiciels', paymentMethod: 'Carte bancaire', ...(otherCurrency ? { currency: otherCurrency } : {}) },
    { direction: 'expense', name: 'Journal numérique', amountCents: 999, cycleUnit: 'month', anchorDate: m(-12, 2), category: 'Divertissement', paymentMethod: 'Carte bancaire', endDate: m(-1, 2) },
    { direction: 'income', name: 'Salaire', amountCents: 245_000, cycleUnit: 'month', anchorDate: m(-24, 28), incomeType: 'Salaire', forDemoUser: true },
    { direction: 'income', name: 'Salaire', amountCents: 210_000, cycleUnit: 'month', anchorDate: m(-24, 1), incomeType: 'Salaire', beneficiaryName: 'Camille' },
    { direction: 'income', name: 'Allocations familiales', amountCents: 14_199, cycleUnit: 'month', anchorDate: m(-10, 5), incomeType: 'Allocations', beneficiaryName: 'Camille' },
    { direction: 'income', name: 'Prime de fin d’année', amountCents: 80_000, cycleUnit: 'year', anchorDate: iso(new Date(Date.UTC(today.getUTCFullYear(), 11, 15))), incomeType: 'Prime', forDemoUser: true },
  ];
}

/** Noms des données d'exemple en anglais (#88) ; listes préremplies : même rang dans DEFAULTS. */
const ENGLISH_NAMES: Record<string, string> = {
  'Streaming vidéo': 'Video streaming',
  'Musique en ligne': 'Music streaming',
  'Box internet': 'Home internet',
  'Forfait mobile': 'Mobile plan',
  Électricité: 'Electricity',
  Loyer: 'Rent',
  'Assurance habitation': 'Home insurance',
  'Salle de sport': 'Gym',
  'Stockage en ligne': 'Cloud storage',
  'Logiciel de retouche photo': 'Photo editing software',
  'Journal numérique': 'Digital newspaper',
  Salaire: 'Salary',
  'Allocations familiales': 'Child benefit',
  'Prime de fin d’année': 'Year-end bonus',
};

/** Les mêmes données dans une autre langue : noms traduits, listes préremplies de cette langue. */
function inLocale(entries: SampleEntry[], locale: Locale): SampleEntry[] {
  if (locale === 'fr') return entries;
  const list = (table: 'category' | 'payment_method' | 'income_type', name: string | undefined) =>
    name === undefined ? undefined : DEFAULTS[locale][table][DEFAULTS.fr[table].indexOf(name)];
  return entries.map((entry) => ({
    ...entry,
    name: ENGLISH_NAMES[entry.name] ?? entry.name,
    category: list('category', entry.category),
    paymentMethod: list('payment_method', entry.paymentMethod),
    incomeType: list('income_type', entry.incomeType),
  }));
}

async function idOf(client: pg.PoolClient, table: string, householdId: string, name: string | undefined): Promise<string | null> {
  if (!name) return null;
  const { rows } = await client.query<{ id: string }>(`SELECT id FROM ${table} WHERE household_id = $1 AND name = $2`, [householdId, name]);
  return rows[0]?.id ?? null;
}

/**
 * Remise à zéro : efface tous les foyers, comptes et sessions de la base de démo, puis recrée le
 * foyer d'exemple. Refusée hors d'une base marquée démo. Renvoie le nombre d'entrées créées.
 */
export async function resetDemo(db: Db, mode: Mode, now: Date = new Date()): Promise<number> {
  if (!(await isDemoDatabase(db))) {
    throw new Error('demo-reset refusé : cette base n’est pas une base de démonstration (KALENDE_DEMO=on). Rien n’a été modifié.');
  }
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const rates = await loadRates(db);
  const otherCurrency = convertible(rates, 'USD', 'EUR') ? 'USD' : null;
  const today = new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
  const households = [
    { locale: 'fr' as const, name: 'Démo Kalende', displayName: 'Alex (démo)', username: DEMO_USERNAME, email: DEMO_EMAIL },
    { locale: 'en' as const, name: 'Kalende demo', displayName: 'Alex (demo)', username: DEMO_USERNAME_EN, email: DEMO_EMAIL_EN },
  ];
  return transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [DEMO_LOCK]);
    await client.query('DELETE FROM session');
    await client.query('DELETE FROM mail_log');
    await client.query('DELETE FROM household');
    let created = 0;
    for (const demo of households) {
      created += await createDemoHousehold(client, demo, passwordHash, inLocale(sampleEntries(today, otherCurrency), demo.locale));
    }
    return created;
  });
}

/** Un foyer d'exemple, son compte admin public et ses données ; renvoie le nombre d'entrées. */
async function createDemoHousehold(
  client: pg.PoolClient,
  demo: { locale: Locale; name: string; displayName: string; username: string; email: string },
  passwordHash: string,
  entries: SampleEntry[],
): Promise<number> {
  {
    const household = await client.query<{ id: string }>(
      "INSERT INTO household (name, currency, timezone, monthly_limit_cents) VALUES ($1, 'EUR', 'Europe/Paris', 450000) RETURNING id",
      [demo.name],
    );
    const householdId = (household.rows[0] as { id: string }).id;
    const user = await client.query<{ id: string }>(
      `INSERT INTO app_user (household_id, username, email, email_verified_at, display_name, password_hash, role, locale)
       VALUES ($1, $2, $3, now(), $4, $5, 'admin', $6) RETURNING id`,
      [householdId, demo.username, demo.email, demo.displayName, passwordHash, demo.locale],
    );
    const userId = (user.rows[0] as { id: string }).id;
    await seedReferences(client, householdId, undefined, demo.locale);
    for (const entry of entries) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO recurring_entry
           (household_id, direction, name, currency, category_id, payment_method_id, income_type_id, user_id, beneficiary_name, end_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [
          householdId,
          entry.direction,
          entry.name,
          entry.currency ?? 'EUR',
          await idOf(client, 'category', householdId, entry.category),
          await idOf(client, 'payment_method', householdId, entry.paymentMethod),
          await idOf(client, 'income_type', householdId, entry.incomeType),
          entry.forDemoUser ? userId : null,
          entry.beneficiaryName ?? null,
          entry.endDate ?? null,
        ],
      );
      const entryId = (rows[0] as { id: string }).id;
      await client.query(
        `INSERT INTO revision (entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date)
         VALUES ($1, $2, $3, $4, 1, $2)`,
        [entryId, entry.anchorDate, entry.amountCents, entry.cycleUnit],
      );
      if (entry.revision) {
        await client.query('INSERT INTO revision (entry_id, effective_from, amount_cents) VALUES ($1, $2, $3)', [entryId, ...entry.revision]);
      }
    }
    return entries.length;
  }
}
