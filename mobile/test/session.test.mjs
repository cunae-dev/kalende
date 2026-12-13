import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_TIMEOUT_MS,
  closeLocalSession,
  performLogout,
  readSessionFrom,
  saveSessionTo,
  scheduleSessionExpiry,
  SESSION_KEY,
} from '../src/session-logic.ts';

function memoryStore(overrides = {}) {
  const data = new Map();
  return {
    data,
    async getItemAsync(key) {
      return data.has(key) ? data.get(key) : null;
    },
    async setItemAsync(key, value) {
      data.set(key, value);
    },
    async deleteItemAsync(key) {
      data.delete(key);
    },
    ...overrides,
  };
}

const sampleSession = {
  token: 'tok_123',
  expiresAt: '2026-12-31T00:00:00.000Z',
  user: { id: 'u1', displayName: 'Alice', role: 'admin', locale: 'fr', disabled: false, mustChangePassword: false },
};

test('readSessionFrom lit une session valide et rejette une donnée corrompue', async () => {
  const store = memoryStore();
  assert.equal(await readSessionFrom(store), null);

  await saveSessionTo(store, sampleSession);
  assert.deepEqual(await readSessionFrom(store), sampleSession);

  store.data.set(SESSION_KEY, '{invalide');
  assert.equal(await readSessionFrom(store), null);

  store.data.set(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: 'pas-une-date' }));
  assert.equal(await readSessionFrom(store), null);
});

test('saveSessionTo propage une erreur de suppression du jeton à la déconnexion', async () => {
  const store = memoryStore({
    async deleteItemAsync() {
      throw new Error('keystore locked');
    },
    async setItemAsync() {
      throw new Error('keystore locked too');
    },
  });
  await assert.rejects(() => saveSessionTo(store, null), /keystore locked/);
});

test('saveSessionTo tolère une erreur d’écriture sans bloquer la session en mémoire', async () => {
  const store = memoryStore({
    async setItemAsync() {
      throw new Error('disk full');
    },
  });
  await assert.doesNotReject(() => saveSessionTo(store, sampleSession));
});

test('performLogout déconnecte localement même hors ligne ou en erreur 500', async () => {
  let cleared = 0;
  await performLogout(
    async () => { throw new Error('network offline'); },
    async () => { cleared += 1; },
  );
  assert.equal(cleared, 1);

  await performLogout(
    async () => { throw Object.assign(new Error('500'), { status: 500 }); },
    async () => { cleared += 1; },
  );
  assert.equal(cleared, 2);
});

test('performLogout propage une erreur de suppression du stockage sécurisé', async () => {
  await assert.rejects(
    () => performLogout(
      async () => undefined,
      async () => { throw new Error('delete failed'); },
    ),
    /delete failed/,
  );
});

test('scheduleSessionExpiry reprogramme au-delà de 24,85 jours pour une session de 30 jours', () => {
  const DAY = 86_400_000;
  let current = Date.parse('2026-12-01T00:00:00.000Z');
  const expiresAt = new Date(current + 30 * DAY).toISOString();
  const timers = [];
  let expired = 0;

  const cancel = scheduleSessionExpiry(expiresAt, () => { expired += 1; }, {
    now: () => current,
    setTimer: (cb, ms) => {
      const entry = { cb, ms, cleared: false };
      timers.push(entry);
      return entry;
    },
    clearTimer: (entry) => { entry.cleared = true; },
  });

  // Premier timer plafonné à MAX_TIMEOUT_MS : ne déconnecte pas encore.
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, MAX_TIMEOUT_MS);
  current += MAX_TIMEOUT_MS;
  timers[0].cb();
  assert.equal(expired, 0);

  // Second timer couvre exactement le reliquat (~5,15 jours).
  assert.equal(timers.length, 2);
  assert.equal(timers[1].ms, 30 * DAY - MAX_TIMEOUT_MS);
  current += timers[1].ms;
  timers[1].cb();
  assert.equal(expired, 1);

  cancel();
});

test('scheduleSessionExpiry annule proprement le timer en attente', () => {
  let current = Date.parse('2026-12-01T00:00:00.000Z');
  const expiresAt = new Date(current + 60_000).toISOString();
  const timers = [];
  let expired = 0;

  const cancel = scheduleSessionExpiry(expiresAt, () => { expired += 1; }, {
    now: () => current,
    setTimer: (cb, ms) => {
      const entry = { cb, ms, cleared: false };
      timers.push(entry);
      return entry;
    },
    clearTimer: (entry) => { entry.cleared = true; },
  });

  cancel();
  assert.equal(timers[0].cleared, true);
  current += 60_000;
  timers[0].cb();
  assert.equal(expired, 0);
});

test('jeton impossible à supprimer : il est écrasé et la relance ne restaure pas la session (#142)', async () => {
  const store = memoryStore({ async deleteItemAsync() { throw new Error('refusé'); } });
  await saveSessionTo(store, sampleSession);
  await saveSessionTo(store, null);
  assert.equal(await readSessionFrom(store), null);
});

test('performLogout n’attend pas un réseau suspendu (#142)', async () => {
  let cleared = false;
  await performLogout(() => new Promise(() => {}), async () => { cleared = true; });
  assert.equal(cleared, true);
});

test('closeLocalSession tente les deux effacements, signale l’échec, réussit au réessai (#142)', async () => {
  let refuse = true;
  let reminders = 0;
  const session = async () => { if (refuse) throw new Error('effacement refusé'); };
  const clear = async () => { reminders += 1; };
  await assert.rejects(() => closeLocalSession(session, clear), /effacement refusé/);
  assert.equal(reminders, 1);
  refuse = false;
  await closeLocalSession(session, clear);
  assert.equal(reminders, 2);
});
