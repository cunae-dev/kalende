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
  de: ['Typ', 'Name', 'Aktueller Betrag', 'Währung', 'Turnus', 'Alle', 'Referenzdatum', 'Nächste Fälligkeit', 'Status', 'Enddatum', 'Kategorie', 'Zahlungsmethode', 'Einkommensart', 'Empfänger', 'Notizen'],
  es: ['Tipo', 'Nombre', 'Importe actual', 'Divisa', 'Periodicidad', 'Cada', 'Fecha de referencia', 'Próximo vencimiento', 'Estado', 'Fecha de fin', 'Categoría', 'Medio de pago', 'Tipo de ingreso', 'Beneficiario', 'Notas'],
  nl: ['Type', 'Naam', 'Huidig bedrag', 'Valuta', 'Frequentie', 'Elke', 'Referentiedatum', 'Volgende vervaldatum', 'Status', 'Einddatum', 'Categorie', 'Betaalmethode', 'Type inkomen', 'Begunstigde', 'Notities'],
  pt: ['Tipo', 'Nome', 'Montante atual', 'Moeda', 'Periodicidade', 'A cada', 'Data de referência', 'Próximo vencimento', 'Estado', 'Data de fim', 'Categoria', 'Método de pagamento', 'Tipo de rendimento', 'Beneficiário', 'Notas'],
  it: ['Tipo', 'Nome', 'Importo attuale', 'Valuta', 'Periodicità', 'Ogni', 'Data di riferimento', 'Prossima scadenza', 'Stato', 'Data di fine', 'Categoria', 'Metodo di pagamento', 'Tipo di entrata', 'Beneficiario', 'Note'],
  pl: ['Typ', 'Nazwa', 'Bieżąca kwota', 'Waluta', 'Cykl', 'Co', 'Data odniesienia', 'Następny termin', 'Status', 'Data zakończenia', 'Kategoria', 'Metoda płatności', 'Rodzaj przychodu', 'Odbiorca', 'Notatki'],
  sv: ['Typ', 'Namn', 'Aktuellt belopp', 'Valuta', 'Period', 'Varje', 'Referensdatum', 'Nästa förfallodag', 'Status', 'Slutdatum', 'Kategori', 'Betalningsmetod', 'Inkomsttyp', 'Mottagare', 'Anteckningar'],
  cs: ['Typ', 'Název', 'Aktuální částka', 'Měna', 'Cyklus', 'Interval', 'Referenční datum', 'Příští splatnost', 'Stav', 'Datum ukončení', 'Kategorie', 'Způsob platby', 'Typ příjmu', 'Příjemce', 'Poznámky'],
  da: ['Type', 'Navn', 'Aktuelt beløb', 'Valuta', 'Periode', 'Hver', 'Referencedato', 'Næste forfaldsdato', 'Status', 'Slutdato', 'Kategori', 'Betalingsmetode', 'Indkomsttype', 'Modtager', 'Noter'],
};
/** Colonne ajoutée seulement quand l'option pro/perso est active (#105, revue #114). */
const SCOPE_HEADER: Record<Locale, string> = { fr: 'Périmètre', en: 'Scope', de: 'Bereich', es: 'Ámbito', nl: 'Bereik', pt: 'Âmbito', it: 'Ambito', pl: 'Zakres', sv: 'Område', cs: 'Oblast', da: 'Område' };
const BOM = String.fromCharCode(0xfeff);
const WORDS: Record<Locale, Record<string, string>> = {
  fr: { expense: 'Abonnement', income: 'Revenu', week: 'semaine', month: 'mois', year: 'an', active: 'actif', ended: 'arrêté', personal: 'Perso', professional: 'Pro' },
  en: { expense: 'Subscription', income: 'Income', week: 'week', month: 'month', year: 'year', active: 'active', ended: 'ended', personal: 'Personal', professional: 'Professional' },
  de: { expense: 'Abo', income: 'Einnahme', week: 'Woche', month: 'Monat', year: 'Jahr', active: 'aktiv', ended: 'beendet', personal: 'Privat', professional: 'Beruflich' },
  es: { expense: 'Suscripción', income: 'Ingreso', week: 'semana', month: 'mes', year: 'año', active: 'activa', ended: 'finalizada', personal: 'Personal', professional: 'Profesional' },
  nl: { expense: 'Abonnement', income: 'Inkomsten', week: 'week', month: 'maand', year: 'jaar', active: 'actief', ended: 'gestopt', personal: 'Privé', professional: 'Zakelijk' },
  pt: { expense: 'Subscrição', income: 'Rendimento', week: 'semana', month: 'mês', year: 'ano', active: 'ativo', ended: 'terminado', personal: 'Pessoal', professional: 'Profissional' },
  it: { expense: 'Abbonamento', income: 'Entrata', week: 'settimana', month: 'mese', year: 'anno', active: 'attivo', ended: 'terminato', personal: 'Personale', professional: 'Professionale' },
  pl: { expense: 'Subskrypcja', income: 'Przychód', week: 'tydzień', month: 'miesiąc', year: 'rok', active: 'aktywne', ended: 'zakończone', personal: 'Prywatne', professional: 'Firmowe' },
  sv: { expense: 'Abonnemang', income: 'Inkomst', week: 'vecka', month: 'månad', year: 'år', active: 'aktiv', ended: 'avslutad', personal: 'Privat', professional: 'Arbete' },
  cs: { expense: 'Předplatné', income: 'Příjem', week: 'týden', month: 'měsíc', year: 'rok', active: 'aktivní', ended: 'ukončeno', personal: 'Osobní', professional: 'Pracovní' },
  da: { expense: 'Abonnement', income: 'Indkomst', week: 'uge', month: 'måned', year: 'år', active: 'aktiv', ended: 'afsluttet', personal: 'Privat', professional: 'Erhverv' },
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
