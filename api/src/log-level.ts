// LOG_LEVEL (#56) : niveau du journal, réglable sans reconstruire l'image. Défaut info. Même en
// debug, les journaux ne contiennent ni adresse, ni nom, ni mot de passe, ni jeton, ni paramètre d'URL.
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export function parseLogLevel(value: string | undefined): LogLevel {
  const raw = (value ?? '').trim().toLowerCase();
  if (raw === '') return 'info';
  if ((LOG_LEVELS as readonly string[]).includes(raw)) return raw as LogLevel;
  throw new Error(`LOG_LEVEL=${raw} refusé : ${LOG_LEVELS.join(', ')}.`);
}

// Le message d'une erreur peut reprendre une saisie. Dans la pile V8, le retirer en entier,
// y compris ses lignes suivantes, avant de conserver uniquement les lignes d'appel.
export function errorLogFields(error: unknown): { type?: string; code?: string; stack?: string } {
  if (!(error instanceof Error)) return {};
  const code = (error as { code?: unknown }).code;
  const stack = error.stack?.split('\n')
    .slice(error.message.split('\n').length)
    .filter((line) => line.startsWith('    at '))
    .join('\n');
  return {
    type: error.name,
    ...(typeof code === 'string' && /^[A-Z0-9_]{1,48}$/.test(code) ? { code } : {}),
    ...(stack ? { stack } : {}),
  };
}

/**
 * Réglages du journal du serveur (Fastify/pino) : niveau, et requêtes réduites à la méthode et au
 * chemin (ni adresse IP, ni paramètres d'URL, ni en-têtes : ni jeton, ni cookie). `stream` : tests.
 */
export function loggerOptions(level: LogLevel, stream?: { write: (line: string) => void }) {
  return {
    level,
    ...(stream ? { stream } : {}),
    serializers: {
      req: (request: { method: string; url: string }) => ({ method: request.method, path: request.url.split('?')[0] }),
      res: (reply: { statusCode: number }) => ({ statusCode: reply.statusCode }),
    },
  };
}
