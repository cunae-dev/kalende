import type pg from 'pg';
import { DEFAULT_LOCALE, type Locale } from './locale.ts';

// Références proposées à chaque foyer (#50). Modifier ces listes change ce que reçoivent les
// foyers créés ensuite ; les foyers existants les ont reçues une fois (étapes de migration 004
// pour les catégories et moyens de paiement, 008 pour les types de revenu), et chacun peut
// ensuite les renommer ou les supprimer.

/** Moyens de paiement, dans l'ordre d'affichage voulu. */
export const DEFAULT_PAYMENT_METHODS = [
  'Carte bancaire',
  'Prélèvement SEPA',
  'Virement SEPA',
  'PayPal',
  'Alma',
  'Klarna',
] as const;

/** Catégories : liste de l'utilisateur, puis celles proposées par l'équipe (#50). */
export const DEFAULT_CATEGORIES = [
  'Sport',
  'Divertissement',
  'Électricité',
  'Loyer',
  'Cosmétique',
  'Internet',
  'Mobile',
  'Gaz',
  'Eau',
  'Assurance',
  'Transport',
  'Streaming',
  'Logiciels',
] as const;

/** Types de revenu (liste à confirmer). */
export const DEFAULT_INCOME_TYPES = [
  'Salaire',
  'Prime',
  'Allocations',
  'Retraite',
  'Indemnités chômage',
  'Loyer perçu',
] as const;

type Client = pg.Pool | pg.PoolClient;
type Table = 'category' | 'payment_method' | 'income_type';

/** Listes par langue (#83) : un foyer reçoit celles de la langue de son premier compte. */
export const DEFAULTS: Record<Locale, Record<Table, readonly string[]>> = {
  fr: {
    category: DEFAULT_CATEGORIES,
    payment_method: DEFAULT_PAYMENT_METHODS,
    income_type: DEFAULT_INCOME_TYPES,
  },
  en: {
    category: ['Sport', 'Entertainment', 'Electricity', 'Rent', 'Beauty', 'Internet', 'Mobile', 'Gas', 'Water', 'Insurance', 'Transport', 'Streaming', 'Software'],
    payment_method: ['Bank card', 'Direct debit', 'Bank transfer', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Salary', 'Bonus', 'Benefits', 'Pension', 'Unemployment benefits', 'Rental income'],
  },
  de: {
    category: ['Sport', 'Unterhaltung', 'Strom', 'Miete', 'Kosmetik', 'Internet', 'Mobilfunk', 'Gas', 'Wasser', 'Versicherung', 'Transport', 'Streaming', 'Software'],
    payment_method: ['Bankkarte', 'SEPA-Lastschrift', 'SEPA-Überweisung', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Gehalt', 'Prämie', 'Sozialleistungen', 'Rente', 'Arbeitslosengeld', 'Mieteinnahmen'],
  },
  es: {
    category: ['Deporte', 'Ocio', 'Electricidad', 'Alquiler', 'Cosmética', 'Internet', 'Móvil', 'Gas', 'Agua', 'Seguro', 'Transporte', 'Streaming', 'Software'],
    payment_method: ['Tarjeta bancaria', 'Domiciliación SEPA', 'Transferencia SEPA', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Salario', 'Prima', 'Prestaciones', 'Jubilación', 'Prestación por desempleo', 'Ingresos por alquiler'],
  },
  nl: {
    category: ['Sport', 'Ontspanning', 'Elektriciteit', 'Huur', 'Verzorging', 'Internet', 'Mobiel', 'Gas', 'Water', 'Verzekering', 'Vervoer', 'Streaming', 'Software'],
    payment_method: ['Bankkaart', 'SEPA-incasso', 'SEPA-overschrijving', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Salaris', 'Bonus', 'Uitkeringen', 'Pensioen', 'Werkloosheidsuitkering', 'Huurinkomsten'],
  },
  pt: {
    category: ['Desporto', 'Entretenimento', 'Eletricidade', 'Renda', 'Cosmética', 'Internet', 'Telemóvel', 'Gás', 'Água', 'Seguro', 'Transportes', 'Streaming', 'Software'],
    payment_method: ['Cartão bancário', 'Débito direto SEPA', 'Transferência SEPA', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Salário', 'Prémio', 'Prestações sociais', 'Pensão', 'Subsídio de desemprego', 'Rendas recebidas'],
  },
  it: {
    category: ['Sport', 'Intrattenimento', 'Elettricità', 'Affitto', 'Cosmetica', 'Internet', 'Cellulare', 'Gas', 'Acqua', 'Assicurazione', 'Trasporti', 'Streaming', 'Software'],
    payment_method: ['Carta bancaria', 'Addebito diretto SEPA', 'Bonifico SEPA', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Stipendio', 'Premio', 'Sussidi', 'Pensione', 'Indennità di disoccupazione', 'Affitti percepiti'],
  },
  pl: {
    category: ['Sport', 'Rozrywka', 'Prąd', 'Czynsz', 'Kosmetyki', 'Internet', 'Telefon komórkowy', 'Gaz', 'Woda', 'Ubezpieczenie', 'Transport', 'Streaming', 'Oprogramowanie'],
    payment_method: ['Karta płatnicza', 'Polecenie zapłaty SEPA', 'Przelew SEPA', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Wynagrodzenie', 'Premia', 'Świadczenia', 'Emerytura', 'Zasiłek dla bezrobotnych', 'Przychody z najmu'],
  },
  sv: {
    category: ['Sport', 'Underhållning', 'El', 'Hyra', 'Kosmetika', 'Internet', 'Mobiltelefoni', 'Gas', 'Vatten', 'Försäkring', 'Transport', 'Streaming', 'Programvara'],
    payment_method: ['Bankkort', 'SEPA-autogiro', 'SEPA-överföring', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Lön', 'Bonus', 'Bidrag', 'Pension', 'Arbetslöshetsersättning', 'Hyresintäkter'],
  },
  cs: {
    category: ['Sport', 'Zábava', 'Elektřina', 'Nájem', 'Kosmetika', 'Internet', 'Mobilní telefon', 'Plyn', 'Voda', 'Pojištění', 'Doprava', 'Streamování', 'Software'],
    payment_method: ['Platební karta', 'SEPA inkaso', 'SEPA převod', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Mzda', 'Prémie', 'Dávky', 'Důchod', 'Podpora v nezaměstnanosti', 'Příjmy z pronájmu'],
  },
  da: {
    category: ['Sport', 'Underholdning', 'El', 'Husleje', 'Kosmetik', 'Internet', 'Mobiltelefoni', 'Gas', 'Vand', 'Forsikring', 'Transport', 'Streaming', 'Software'],
    payment_method: ['Betalingskort', 'SEPA-direkte debitering', 'SEPA-overførsel', 'PayPal', 'Alma', 'Klarna'],
    income_type: ['Løn', 'Bonus', 'Ydelser', 'Pension', 'Dagpenge', 'Lejeindtægter'],
  },
};

/**
 * Ajoute à un foyer les références manquantes des tables données (toutes par défaut) ;
 * un nom déjà présent (casse ignorée) est gardé tel quel.
 */
export async function seedReferences(
  db: Client,
  householdId: string,
  tables: readonly Table[] = ['category', 'payment_method', 'income_type'],
  locale: Locale = DEFAULT_LOCALE,
): Promise<void> {
  for (const table of tables) {
    const names = DEFAULTS[locale][table];
    await db.query(
      `INSERT INTO ${table} (household_id, name)
       SELECT $1, d.name FROM unnest($2::text[]) AS d(name)
       WHERE NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.household_id = $1 AND lower(t.name) = lower(d.name))`,
      [householdId, names],
    );
  }
}

/** Étapes de migration écrites en code, appliquées une fois, dans l'ordre des noms avec les fichiers SQL. */
export const CODE_MIGRATIONS = [
  {
    name: '004_references_par_defaut',
    async run(client: pg.PoolClient): Promise<void> {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM household');
      // Liste figée : l'étape fait ce qu'elle faisait quand les bases existantes l'ont reçue.
      for (const { id } of rows) await seedReferences(client, id, ['category', 'payment_method']);
    },
  },
  {
    name: '008_types_revenu_par_defaut',
    async run(client: pg.PoolClient): Promise<void> {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM household');
      for (const { id } of rows) await seedReferences(client, id, ['income_type']);
    },
  },
];
