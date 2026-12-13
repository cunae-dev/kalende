import { ApiError, type FieldIssue } from './api.ts';
import { hasKey, locale, t } from './i18n/index.ts';

export type FieldErrors = Map<string, string[]>;

export function getFieldErrors(cause: unknown): FieldErrors {
  const errors: FieldErrors = new Map();
  if (!(cause instanceof ApiError) || cause.status !== 422) return errors;
  for (const issue of cause.errors) {
    const field = issue.field.replace(/^\//, '').replaceAll('/', '.');
    const messages = errors.get(field) ?? [];
    const message = fieldMessage(issue);
    if (!messages.includes(message)) errors.set(field, [...messages, message]);
  }
  return errors;
}

/**
 * Texte d'une erreur de champ dans la langue de l'interface (#83), d'après son code stable (!71) et
 * ses bornes (limit). Code absent (serveur antérieur), inconnu ou borne manquante : le texte du
 * serveur en français (il est en français), un message générique dans une autre langue.
 */
export function fieldMessage(issue: FieldIssue): string {
  const fallback = locale() === 'fr' && issue.message ? issue.message : t('field.invalid');
  const key = `field.${issue.code ?? ''}`;
  if (!hasKey(key)) return fallback;
  const text = t(key, issue.params ?? {});
  return /\{\w+\}/.test(text) ? fallback : text;
}

export function fieldAttributes(errors: FieldErrors, field: string, prefix: string) {
  return errors.has(field)
    ? { 'aria-invalid': true as const, 'aria-describedby': `${prefix}-${field}-error` }
    : {};
}

export function formValue(fields: FormData, name: string) {
  return String(fields.get(name) ?? '').trim();
}
