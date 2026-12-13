// Schémas JSON repris de docs/api/openapi.yaml (contrat mergé, MR !1).
import { invalid } from './problem.ts';

export const Name = { type: 'string', minLength: 1, maxLength: 100 } as const;
export const Email = { type: 'string', format: 'email', maxLength: 254 } as const;
/** Pseudo (standalone) : règle de la 0.2, jamais de @. */
export const Username = { type: 'string', pattern: '^[A-Za-z0-9._-]{3,50}$' } as const;
export const Password = { type: 'string', minLength: 12, maxLength: 200 } as const;
export const Currency = { type: 'string', pattern: '^[A-Z]{3}$' } as const;
export const LimitCents = { type: ['integer', 'null'], minimum: 0, maximum: 1_000_000_000_000 } as const;
export const AmountCents = { type: 'integer', minimum: 0, maximum: 1_000_000_000_000 } as const;
export const OptionalId = { type: ['string', 'null'], format: 'uuid' } as const;
export const OptionalDate = { type: ['string', 'null'], format: 'date' } as const;
export const Notes = { type: ['string', 'null'], maxLength: 2000 } as const;
export const Month = { type: 'string', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' } as const;
export const IdParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
} as const;

export const Schedule = {
  type: 'object',
  additionalProperties: false,
  required: ['cycleUnit', 'cycleInterval', 'anchorDate'],
  properties: {
    cycleUnit: { enum: ['week', 'month', 'year'] },
    cycleInterval: { type: 'integer', minimum: 1, maximum: 120 },
    anchorDate: { type: 'string', format: 'date' },
  },
} as const;

/** ISO 4217 à 2 décimales ; tout autre code : 422 unsupported_currency. */
export function assertCurrency(code: string, field = 'currency'): void {
  const known = Intl.supportedValuesOf('currency').includes(code);
  const decimals = known
    ? new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits
    : undefined;
  if (decimals !== 2) throw invalid(field, 'devise ISO 4217 à 2 décimales attendue', 'unsupported_currency');
}

/** Fuseau IANA reconnu par le moteur. */
export function assertTimezone(timezone: string, field = 'timezone'): void {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw invalid(field, 'fuseau IANA inconnu', 'validation_failed', 'unknown_timezone');
  }
}
