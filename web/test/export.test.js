import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi, csvFileName } from '../src/lib/api.ts';
import { createExportSessions, downloadExport } from '../src/lib/download-export.ts';

function fakeTransport() {
  /** @type {string[]} */
  const events = [];
  /** @type {Array<() => void>} */
  const scheduled = [];
  let created = 0;
  return {
    events,
    scheduled,
    transport: {
      createObjectURL: () => {
        const url = `blob:export-${++created}`;
        events.push(`create:${url}`);
        return url;
      },
      revokeObjectURL: (/** @type {string} */ url) => {
        events.push(`revoke:${url}`);
      },
      trigger: (/** @type {string} */ url, /** @type {string} */ name) => {
        events.push(`trigger:${url}:${name}`);
      },
      schedule: (/** @type {() => void} */ fn, /** @type {number} */ delayMs) => {
        events.push(`schedule:${delayMs}`);
        scheduled.push(fn);
        return scheduled.length;
      },
    },
  };
}

test('export CSV (#100) : lu avec le jeton, séparateur en paramètre, nom du serveur', async () => {
  /** @type {Array<{ url: string, init: RequestInit }>} */
  const requests = [];
  const client = createApi({
    token: 'jeton-exemple',
    fetcher: async (url, init) => {
      requests.push({ url, init });
      return new globalThis.Response('﻿"type";"nom"\r\n', {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="kalende-2026-11-30.csv"' },
      });
    },
  });
  const controller = new globalThis.AbortController();
  const { blob, name } = await client.exportEntries('comma', { signal: controller.signal });
  assert.equal(requests[0].url, '/api/v1/export/entries.csv?separator=comma');
  assert.equal(new globalThis.Headers(requests[0].init.headers).get('Authorization'), 'Bearer jeton-exemple');
  assert.equal(requests[0].init.signal, controller.signal);
  assert.equal(name, 'kalende-2026-11-30.csv');
  assert.match(await blob.text(), /"type";"nom"/);
});

test('nom du fichier : celui du serveur, sinon la date du jour ; jamais un nom arbitraire', () => {
  assert.equal(csvFileName('attachment; filename="kalende-2026-01-02.csv"'), 'kalende-2026-01-02.csv');
  assert.equal(csvFileName(null, new Date(2026, 0, 5)), 'kalende-2026-01-05.csv');
  assert.equal(csvFileName('attachment; filename="../../etc/passwd"', new Date(2026, 10, 30)), 'kalende-2026-11-30.csv');
});

test('export CSV normal sans déconnexion (#143) : un téléchargement puis révocation de l’URL temporaire', async () => {
  const sessions = createExportSessions();
  sessions.setToken('jeton-compte-a');
  const { events, scheduled, transport } = fakeTransport();
  const client = {
    exportEntries: async () => ({
      blob: new globalThis.Blob(['"type";"nom"\r\n'], { type: 'text/csv' }),
      name: 'kalende-2026-12-13.csv',
    }),
  };

  const name = await downloadExport(client, 'semicolon', {
    session: sessions.capture(),
    transport,
  });

  assert.equal(name, 'kalende-2026-12-13.csv');
  assert.deepEqual(events, [
    'create:blob:export-1',
    'trigger:blob:export-1:kalende-2026-12-13.csv',
    'schedule:1000',
  ]);
  assert.equal(scheduled.length, 1);
  scheduled[0]();
  assert.equal(events.at(-1), 'revoke:blob:export-1');
});

test('export CSV différé après déconnexion A puis ouverture compte B (#143) : requête annulée et zéro téléchargement', async () => {
  const sessions = createExportSessions();
  sessions.setToken('jeton-compte-a');
  const { events, transport } = fakeTransport();
  let aborted = false;
  let releaseResponse = () => {};
  const deferred = new Promise((resolve) => {
    releaseResponse = () => resolve({
      blob: new globalThis.Blob(['secret-compte-a'], { type: 'text/csv' }),
      name: 'kalende-2026-12-13.csv',
    });
  });

  const pending = downloadExport(
    {
      exportEntries: (_separator, options) => {
        options?.signal?.addEventListener('abort', () => { aborted = true; }, { once: true });
        return deferred;
      },
    },
    'semicolon',
    { session: sessions.capture(), transport },
  );

  // Déconnexion du compte A, puis connexion au compte B avant l'arrivée de la réponse.
  sessions.setToken(null);
  assert.equal(aborted, true);
  sessions.setToken('jeton-compte-b');

  // Même si la réponse réseau arrive malgré tout, aucun lien ni URL temporaire ne doit être créé.
  releaseResponse();
  const result = await pending;
  assert.equal(result, null);
  assert.deepEqual(events, []);
});

test('destruction de la vue pendant un export (#143) : annule la requête et bloque le téléchargement', async () => {
  const sessions = createExportSessions();
  sessions.setToken('jeton-compte-a');
  const viewController = new globalThis.AbortController();
  const { events, transport } = fakeTransport();
  let aborted = false;
  let releaseResponse = () => {};
  const pending = downloadExport(
    {
      exportEntries: (_separator, options) => new Promise((resolve) => {
        options?.signal?.addEventListener('abort', () => { aborted = true; }, { once: true });
        releaseResponse = () => resolve({
          blob: new globalThis.Blob(['csv'], { type: 'text/csv' }),
          name: 'kalende-2026-12-13.csv',
        });
      }),
    },
    'comma',
    { signal: viewController.signal, session: sessions.capture(), transport },
  );

  viewController.abort();
  assert.equal(aborted, true);
  releaseResponse();
  assert.equal(await pending, null);
  assert.deepEqual(events, []);
});

test('déconnexion lancée puis échouée (#143) : annule l’export en vol sans bloquer le suivant', async () => {
  const sessions = createExportSessions();
  sessions.setToken('jeton-compte-a');
  const { events, scheduled, transport } = fakeTransport();
  const firstExport = sessions.capture();
  let rejectAborted = () => {};

  const canceled = downloadExport(
    {
      exportEntries: (_separator, options) => new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => {
          rejectAborted = () => reject(new globalThis.DOMException('Aborted', 'AbortError'));
          rejectAborted();
        }, { once: true });
      }),
    },
    'semicolon',
    { session: firstExport, transport },
  );

  sessions.cancel();
  assert.equal(await canceled, null);
  assert.equal(firstExport.isActive(), false);
  assert.deepEqual(events, []);

  // La session est finalement restée active : un nouvel export aboutit normalement.
  const nextName = await downloadExport(
    {
      exportEntries: async () => ({
        blob: new globalThis.Blob(['nouveau'], { type: 'text/csv' }),
        name: 'kalende-2026-12-13.csv',
      }),
    },
    'semicolon',
    { session: sessions.capture(), transport },
  );
  assert.equal(nextName, 'kalende-2026-12-13.csv');
  assert.equal(scheduled.length, 1);
  scheduled[0]();
  assert.equal(events.at(-1), 'revoke:blob:export-1');
});

test('erreur réseau sur session active (#143) : l’erreur est propagée à l’écran', async () => {
  const sessions = createExportSessions();
  sessions.setToken('jeton-compte-a');
  const { events, transport } = fakeTransport();

  await assert.rejects(
    downloadExport(
      { exportEntries: async () => { throw new Error('panne réseau'); } },
      'comma',
      { session: sessions.capture(), transport },
    ),
    /panne réseau/,
  );
  assert.deepEqual(events, []);
});
