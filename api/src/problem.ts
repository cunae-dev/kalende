import { STATUS_CODES } from 'node:http';
import type { FastifyReply } from 'fastify';

/**
 * Erreur sur un champ. `code` est stable et sert à traduire (#83) ; `message` est un texte
 * français d'appoint, qui peut changer. `params` : valeurs utiles au texte (ex. `limit`).
 */
export interface FieldError {
  field: string;
  code: string;
  message: string;
  params?: Record<string, string | number>;
}

/** Erreur métier renvoyée au format RFC 9457 (application/problem+json). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: FieldError[] | undefined;

  constructor(status: number, code: string, errors?: FieldError[]) {
    super(code);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

export function sendProblem(
  reply: FastifyReply,
  status: number,
  code: string,
  errors?: FieldError[],
): FastifyReply {
  // Diagnostic (#56) : en debug, chaque refus garde son code et ses champs (jamais une valeur saisie).
  if (status < 500) {
    reply.request.log.debug({ status, code, fields: errors?.map((error) => `${error.field}:${error.code}`) }, 'requête refusée');
  }
  return reply
    .code(status)
    .type('application/problem+json')
    // requestId (#56) : à donner pour un signalement ; l'exploitant retrouve la requête au journal.
    .send({ type: 'about:blank', title: STATUS_CODES[status], status, code, requestId: reply.request.id, ...(errors ? { errors } : {}) });
}

export const unauthorized = () => new ApiError(401, 'unauthorized');
export const forbidden = () => new ApiError(403, 'forbidden');
export const notFound = () => new ApiError(404, 'not_found');
/**
 * 422 sur un champ. `code` : code du problème (défaut `validation_failed`) ; `fieldCode` : code du
 * champ, par défaut le même quand le problème a un code précis.
 */
export const invalid = (
  field: string,
  message: string,
  code = 'validation_failed',
  fieldCode = code,
  params?: Record<string, string | number>,
) => new ApiError(422, code, [{ field, code: fieldCode, message, ...(params ? { params } : {}) }]);
