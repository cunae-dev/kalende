// Export CSV des abonnements et revenus du foyer (#100). Lecture seule, foyer de la session
// seulement. Cellules protégées contre l'exécution de formules dans un tableur (OWASP, injection CSV).
import type { FastifyPluginAsync } from 'fastify';
import { localeOf, type Locale } from '../locale.ts';
import { todayIn } from '../recurrence.ts';
import { householdOf } from '../users.ts';
import { loadEntries, toEntryBase } from '../entries.ts';
import { getHousehold } from './household.ts';

const HEADERS: Record<Locale, string[]> = {
  fr: ['Type', 'Nom', 'Montant actuel', 'Devise', 'Périodicité', 'Tous les', 'Date de référence', 'Prochaine échéance', 'État', 'Date de fin', 'Catégorie', 'Moyen de paiement', 'Type de revenu', 'Bénéficiaire', 'Notes'],
  en: ['Type', 'Name', 'Current amount', 'Currency', 'Frequency', 'Every', 'Anchor date', 'Next payment', 'Status', 'End date', 'Category', 'Payment method', 'Income type', 'Beneficiary', 'Notes'],
};
/** Colonne ajoutée seulement quand l'option pro/perso est active (#105, revue #114). */
const SCOPE_HEADER: Record<Locale, string> = { fr: 'Périmètre', en: 'Scope' };
const BOM = String.fromCharCode(0xfeff);
const WORDS: Record<Locale, Record<string, string>> = {
  fr: { expense: 'Abonnement', income: 'Revenu', week: 'semaine', month: 'mois', year: 'an', active: 'actif', ended: 'arrêté', personal: 'Perso', professional: 'Pro' },
  en: { expense: 'Subscription', income: 'Income', week: 'week', month: 'month', year: 'year', active: 'active', ended: 'ended', personal: 'Personal', professional: 'Professional' },
};

/**
 * Cellule CSV : une valeur qui commencerait par = + - @, une tabulation ou un retour chariot serait
 * lue comme une formule par un tableur ; elle est précédée d'une apostrophe. Toujours entre
 * guillemets, guillemets doublés.
 */
export function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Montant en centimes, écrit avec le séparateur décimal du format (virgule avec « ; »). */
const amount = (cents: number, decimal: ',' | '.') => {
  const whole = Math.trunc(cents / 100);
  return `${whole}${decimal}${String(Math.abs(cents % 100)).padStart(2, '0')}`;
};

export const exportRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.get<{ Querystring: { separator?: 'semicolon' | 'comma' } }>(
    '/export/entries.csv',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { separator: { enum: ['semicolon', 'comma'] } },
        },
      },
    },
    async (request, reply) => {
      const householdId = householdOf(request);
      const locale = localeOf(request.session?.user.locale);
      const household = await getHousehold(db, householdId);
      const today = todayIn(household.timezone, app.now());
      const comma = request.query.separator === 'comma';
      const sep = comma ? ',' : ';';
      const decimal = comma ? '.' : ',';
      const words = WORDS[locale];

      const entries = await loadEntries(db, { householdId });
      const names = async (table: string) =>
        new Map((await db.query<{ id: string; name: string }>(`SELECT id, name FROM ${table} WHERE household_id = $1`, [householdId])).rows.map((r) => [r.id, r.name]));
      const [categories, methods, types, users] = await Promise.all([
        names('category'),
        names('payment_method'),
        names('income_type'),
        db.query<{ id: string; display_name: string }>('SELECT id, display_name FROM app_user WHERE household_id = $1', [householdId])
          .then(({ rows }) => new Map(rows.map((r) => [r.id, r.display_name]))),
      ]);
      const label = (map: Map<string, string>, id: string | null) => (id === null ? null : (map.get(id) ?? null));

      const proEnabled = household.pro_enabled;
      const headers = [...HEADERS[locale]];
      if (proEnabled) headers.splice(1, 0, SCOPE_HEADER[locale]);
      const lines = [headers.map(csvCell).join(sep)];
      for (const entry of entries) {
        const base = toEntryBase(entry, today);
        const { schedule } = base;
        // Montant en vigueur aujourd'hui (la dernière révision déjà commencée, sinon la première).
        const current = [...entry.revisions].reverse().find((r) => r.effectiveFrom <= today) ?? entry.revisions[0];
        lines.push(
          [
            words[entry.direction] ?? entry.direction,
            ...(proEnabled
              ? [entry.professional ? (words.professional ?? 'Pro') : (words.personal ?? 'Perso')]
              : []),
            entry.name,
            current ? amount(current.amountCents, decimal) : null,
            entry.currency.trim(),
            words[schedule.cycleUnit] ?? schedule.cycleUnit,
            schedule.cycleInterval,
            schedule.anchorDate,
            base.nextOccurrence?.date ?? null,
            words[base.status] ?? base.status,
            entry.end_date,
            label(categories, entry.category_id),
            label(methods, entry.payment_method_id),
            label(types, entry.income_type_id),
            entry.user_id !== null ? label(users, entry.user_id) : entry.beneficiary_name,
            entry.notes,
          ]
            .map(csvCell)
            .join(sep),
        );
      }
      // BOM UTF-8 : les tableurs lisent alors les accents correctement. Fin de ligne CRLF (RFC 4180).
      const body = `${BOM}${lines.join('\r\n')}\r\n`;
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="kalende-${today}.csv"`)
        .send(body);
    },
  );
};
