import type pg from 'pg';
import type { Db } from './db.ts';
import { notFound } from './problem.ts';
import { currentSchedule, nextOccurrence, type RevisionData, type Schedule } from './recurrence.ts';

interface EntryRow {
  id: string;
  direction: 'expense' | 'income';
  name: string;
  currency: string;
  category_id: string | null;
  payment_method_id: string | null;
  income_type_id: string | null;
  user_id: string | null;
  beneficiary_name: string | null;
  end_date: string | null;
  notes: string | null;
  /** Marqué pro (#105) ; faux par défaut. */
  professional: boolean;
  /** Empreinte de l'icône personnalisée (#52) ; null sans icône. */
  icon_version: string | null;
}

export interface RevisionRow {
  id: string;
  entry_id: string;
  effective_from: string;
  amount_cents: number;
  cycle_unit: Schedule['cycleUnit'] | null;
  cycle_interval: number | null;
  anchor_date: string | null;
}

export const REVISION_COLUMNS = 'id, entry_id, effective_from, amount_cents, cycle_unit, cycle_interval, anchor_date';

export interface Entry extends EntryRow {
  revisions: (RevisionData & { id: string })[];
}

export function toRevision(row: RevisionRow): RevisionData & { id: string } {
  return {
    id: row.id,
    effectiveFrom: row.effective_from,
    amountCents: row.amount_cents,
    schedule:
      row.cycle_unit && row.cycle_interval && row.anchor_date
        ? { cycleUnit: row.cycle_unit, cycleInterval: row.cycle_interval, anchorDate: row.anchor_date }
        : null,
  };
}

/** Engagements (ou revenus) avec leurs révisions triées par date d'effet. */
export async function loadEntries(
  db: Db | pg.PoolClient,
  filter: { householdId: string; direction?: 'expense' | 'income'; id?: string },
): Promise<Entry[]> {
  // Foyer obligatoire : jamais de lecture hors du foyer de la session.
  const { rows: entries } = await db.query<EntryRow>(
    `SELECT e.id, e.direction, e.name, e.currency, e.category_id, e.payment_method_id,
            e.income_type_id, e.user_id, e.beneficiary_name, e.end_date, e.notes, e.professional,
            i.sha256 AS icon_version
     FROM recurring_entry e
     LEFT JOIN commitment_icon i ON i.entry_id = e.id AND i.household_id = e.household_id
     WHERE e.household_id = $3 AND ($1::text IS NULL OR e.direction = $1) AND ($2::uuid IS NULL OR e.id = $2)
     ORDER BY lower(e.name), e.created_at`,
    [filter.direction ?? null, filter.id ?? null, filter.householdId],
  );
  if (entries.length === 0) return [];
  const { rows: revisions } = await db.query<RevisionRow>(
    `SELECT ${REVISION_COLUMNS} FROM revision WHERE entry_id = ANY($1::uuid[]) ORDER BY effective_from`,
    [entries.map((entry) => entry.id)],
  );
  const byEntry = new Map<string, Entry['revisions']>();
  for (const row of revisions) {
    const list = byEntry.get(row.entry_id) ?? [];
    list.push(toRevision(row));
    byEntry.set(row.entry_id, list);
  }
  return entries.map((entry) => ({ ...entry, revisions: byEntry.get(entry.id) ?? [] }));
}

/** Champs communs aux engagements et aux revenus (EntryBase du contrat). */
export function toEntryBase(entry: Entry, today: string) {
  return {
    id: entry.id,
    name: entry.name,
    currency: entry.currency,
    status: entry.end_date !== null && entry.end_date < today ? 'ended' : 'active',
    endDate: entry.end_date,
    notes: entry.notes,
    professional: entry.professional,
    schedule: currentSchedule(entry.revisions, today),
    nextOccurrence: nextOccurrence(entry.revisions, entry.end_date, today),
    revisions: entry.revisions,
  };
}

export function toCommitment(entry: Entry, today: string) {
  return {
    ...toEntryBase(entry, today),
    categoryId: entry.category_id,
    paymentMethodId: entry.payment_method_id,
    iconVersion: entry.icon_version,
  };
}

export async function loadCommitment(db: Db, householdId: string, id: string): Promise<Entry> {
  const [entry] = await loadEntries(db, { householdId, direction: 'expense', id });
  if (!entry) throw notFound();
  return entry;
}
