import { setImmediate as nextTurn } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNotificationSync, mapPermissionStatus } from '../src/notification-sync.ts';

function sampleOccurrence(date, name = 'Netflix', amountCents = 1399) {
  return {
    entryId: `e-${name}`,
    name,
    direction: 'expense',
    date,
    amountCents,
    currency: 'EUR',
    householdAmountCents: amountCents,
  };
}

test('mapPermissionStatus distingue granted, denied définitif et undetermined', () => {
  assert.equal(mapPermissionStatus('granted', false), 'granted');
  assert.equal(mapPermissionStatus('denied', false), 'denied');
  assert.equal(mapPermissionStatus('denied', true), 'undetermined');
  assert.equal(mapPermissionStatus('undetermined', true), 'undetermined');
});

test('createNotificationSync sérialise deux appels concurrents sans créer de doublons', async () => {
  let lang = 'fr';
  const scheduled = [];
  let cancelCount = 0;
  const slowFetch = Promise.withResolvers();

  const { sync } = createNotificationSync({
    ensureHandler() {},
    async getPermission() { return 'granted'; },
    async ensureChannel() {},
    async cancelAll() {
      cancelCount += 1;
      scheduled.length = 0;
    },
    async schedule(item) {
      await Promise.resolve();
      scheduled.push(item);
    },
    getLocale: () => lang,
    now: () => new Date(2026, 4, 1, 8, 0, 0, 0),
  });

  const first = sync({
    api: { occurrences: () => slowFetch.promise },
    today: '2026-05-01',
    demo: false,
    prefs: { enabled: true, daysBefore: 3, monthlyEnabled: false, monthlyDay: 1 },
  });

  lang = 'en';
  const second = sync({
    api: { occurrences: async () => [sampleOccurrence('2026-05-10', 'Spotify')] },
    today: '2026-05-01',
    demo: false,
    prefs: { enabled: true, daysBefore: 3, monthlyEnabled: false, monthlyDay: 1 },
  });

  const res2 = await second;
  slowFetch.resolve([sampleOccurrence('2026-05-08', 'Netflix')]);
  const res1 = await first;

  assert.equal(res2.scheduled, 1);
  assert.equal(res1.scheduled, 0);
  assert.equal(cancelCount, 1);
  assert.equal(scheduled.length, 1);
  assert.match(scheduled[0].title, /Expense due in 3 days/);
  assert.match(scheduled[0].body, /Spotify/);
});

test('createNotificationSync annule tout quand les rappels sont coupés ou en mode démo', async () => {
  let cancelled = 0;
  let fetched = 0;
  const { sync } = createNotificationSync({
    ensureHandler() {},
    async getPermission() { return 'granted'; },
    async ensureChannel() {},
    async cancelAll() { cancelled += 1; },
    async schedule() { throw new Error('ne doit pas planifier'); },
    getLocale: () => 'fr',
  });

  const resOff = await sync({
    api: { occurrences: async () => { fetched += 1; return []; } },
    today: '2026-05-01',
    demo: false,
    prefs: { enabled: false, daysBefore: 3, monthlyEnabled: false, monthlyDay: 1 },
  });
  const resDemo = await sync({
    api: { occurrences: async () => { fetched += 1; return []; } },
    today: '2026-05-01',
    demo: true,
    prefs: { enabled: true, daysBefore: 3, monthlyEnabled: true, monthlyDay: 1 },
  });

  assert.equal(resOff.scheduled, 0);
  assert.equal(resDemo.scheduled, 0);
  assert.equal(cancelled, 2);
  assert.equal(fetched, 0);
});

const prefs = { enabled: true, daysBefore: 3, monthlyEnabled: false, monthlyDay: 1 };
const params = (occurrences) => ({ api: { occurrences }, today: '2026-05-01', demo: false, prefs });

/** Faux agenda du téléphone. */
function phone(overrides) {
  const agenda = [];
  const reminders = createNotificationSync({
    ensureHandler() {},
    async getPermission() { return 'granted'; },
    async ensureChannel() {},
    async cancelAll() { agenda.length = 0; },
    async schedule(item) { agenda.push(item.body); },
    getLocale: () => 'fr',
    now: () => new Date(2026, 4, 1, 8, 0, 0, 0),
    ...overrides(agenda),
  });
  return { agenda, ...reminders };
}

test('clear pendant la lecture : la réponse tardive ne reprogramme rien (#141)', async () => {
  const { agenda, sync, clear } = phone(() => ({}));
  const fetch = Promise.withResolvers();
  const late = sync(params(() => fetch.promise));
  await nextTurn();
  await clear();
  fetch.resolve([sampleOccurrence('2026-05-10', 'CompteA')]);
  assert.equal((await late).scheduled, 0);
  assert.deepEqual(agenda, []);
});

test('clear pendant une écriture, puis compte B : aucun rappel de A, ceux de B une seule fois (#141)', async () => {
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { agenda, sync, clear } = phone((list) => ({
    async schedule(item) {
      if (item.body.includes('CompteA')) { started.resolve(); await gate.promise; }
      list.push(item.body);
    },
  }));
  const a = sync(params(async () => [sampleOccurrence('2026-05-10', 'CompteA'), sampleOccurrence('2026-05-12', 'CompteA2')]));
  await started.promise;
  const cleared = clear();
  const b = sync(params(async () => [sampleOccurrence('2026-05-11', 'CompteB')]));
  gate.resolve();
  await Promise.all([a, cleared, b]);
  assert.equal(agenda.length, 1);
  assert.match(agenda[0], /CompteB/);
});

test('annulation refusée par le système : erreur propagée, aucun doublon, puis reprise (#141)', async () => {
  let refuse = false;
  const { agenda, sync, clear } = phone((list) => ({
    async cancelAll() {
      if (refuse) throw new Error('service indisponible');
      list.length = 0;
    },
  }));
  const read = async () => [sampleOccurrence('2026-05-10', 'Netflix')];
  await sync(params(read));
  refuse = true;
  await assert.rejects(() => sync(params(read)), /service indisponible/);
  await assert.rejects(() => clear(), /service indisponible/);
  assert.equal(agenda.length, 1);
  refuse = false;
  await clear();
  assert.equal(agenda.length, 0);
});
