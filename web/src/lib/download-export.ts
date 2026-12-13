import type { CsvSeparator, KalendeApi } from './api.ts';

export interface ExportSession {
  readonly signal?: AbortSignal;
  isActive(): boolean;
}

export interface ExportTransport {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  trigger(url: string, name: string): void;
  schedule(fn: () => void, delayMs: number): unknown;
}

export interface DownloadExportOptions {
  signal?: AbortSignal;
  session?: ExportSession;
  revokeDelayMs?: number;
  transport?: ExportTransport;
}

const defaultTransport: ExportTransport = {
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
  trigger: (url, name) => {
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
  },
  schedule: (fn, delayMs) => setTimeout(fn, delayMs),
};

/**
 * Suit la session active pour les exports CSV (#143) : toute fermeture, changement de compte ou
 * demande de déconnexion annule les exports en vol et invalide les contrôles capturés avant elle.
 */
export function createExportSessions() {
  let activeToken: string | null = null;
  let controller = new AbortController();

  function cancel() {
    controller.abort();
    controller = new AbortController();
  }

  function setToken(token: string | null) {
    if (token === activeToken) return;
    activeToken = token;
    cancel();
  }

  function capture(): ExportSession {
    const token = activeToken;
    const { signal } = controller;
    return {
      signal,
      isActive: () => token !== null && activeToken === token && !signal.aborted,
    };
  }

  return { setToken, cancel, capture };
}

export async function downloadExport(
  api: Pick<KalendeApi, 'exportEntries'>,
  separator: CsvSeparator,
  options: DownloadExportOptions = {},
): Promise<string | null> {
  const { signal, session, revokeDelayMs = 1000, transport = defaultTransport } = options;
  const stillAllowed = () =>
    !signal?.aborted && !session?.signal?.aborted && (session ? session.isActive() : true);

  if (!stillAllowed()) return null;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  const sources = [signal, session?.signal].filter((item): item is AbortSignal => item !== undefined);
  for (const source of sources) {
    if (source.aborted) controller.abort();
    else source.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const { blob, name } = await api.exportEntries(separator, { signal: controller.signal });
    if (controller.signal.aborted || !stillAllowed()) return null;
    const url = transport.createObjectURL(blob);
    try {
      transport.trigger(url, name);
    } finally {
      transport.schedule(() => transport.revokeObjectURL(url), revokeDelayMs);
    }
    return name;
  } catch (cause) {
    if (controller.signal.aborted || !stillAllowed()) return null;
    throw cause;
  } finally {
    for (const source of sources) source.removeEventListener('abort', onAbort);
  }
}
