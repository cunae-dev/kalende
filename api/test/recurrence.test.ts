import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Worker } from 'node:worker_threads';
import {
  currentSchedule,
  nextOccurrence,
  occurrencesBetween,
  todayIn,
  type RevisionData,
  type Schedule,
} from '../src/recurrence.ts';

const first = (schedule: Schedule, amountCents = 1000): RevisionData => ({
  effectiveFrom: schedule.anchorDate,
  amountCents,
  schedule,
});
const dates = (revisions: RevisionData[], from: string, to: string, endDate: string | null = null) =>
  occurrencesBetween(revisions, endDate, from, to).map((o) => o.date);

describe('règles de périodicité', () => {
  it('mensuel : 15/01, 15/02, 15/03', () => {
    const r = [first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-15' })];
    assert.deepEqual(dates(r, '2027-01-01', '2027-03-31'), ['2027-01-15', '2027-02-15', '2027-03-15']);
  });

  it('fin de mois : 31/01, 28/02, 31/03, 30/04 (calcul depuis l’ancre)', () => {
    const r = [first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-31' })];
    assert.deepEqual(dates(r, '2027-01-01', '2027-04-30'), [
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });

  it('février bissextile : 31/01, 29/02, 31/03', () => {
    const r = [first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2028-01-31' })];
    assert.deepEqual(dates(r, '2028-01-01', '2028-03-31'), ['2028-01-31', '2028-02-29', '2028-03-31']);
  });

  it('annuel sur un 29/02 : 28/02 les années non bissextiles', () => {
    const r = [first({ cycleUnit: 'year', cycleInterval: 1, anchorDate: '2028-02-29' })];
    assert.deepEqual(dates(r, '2028-01-01', '2032-12-31'), [
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('trimestriel : 30/11/2027, 29/02/2028, 30/05/2028', () => {
    const r = [first({ cycleUnit: 'month', cycleInterval: 3, anchorDate: '2027-11-30' })];
    assert.deepEqual(dates(r, '2027-11-01', '2028-06-30'), ['2027-11-30', '2028-02-29', '2028-05-30']);
  });

  it('hebdomadaire : changement d’heure sans effet', () => {
    const r = [first({ cycleUnit: 'week', cycleInterval: 1, anchorDate: '2027-03-27' })];
    assert.deepEqual(dates(r, '2027-03-01', '2027-04-05'), ['2027-03-27', '2027-04-03']);
  });

  it('hebdomadaire : conserve l’année civile avant 0100', () => {
    const r = [first({ cycleUnit: 'week', cycleInterval: 1, anchorDate: '0099-01-01' })];
    assert.deepEqual(dates(r, '0099-01-01', '0099-01-15'), ['0099-01-01', '0099-01-08', '0099-01-15']);
  });

  it('aucune échéance avant l’ancre ni après la date de fin (incluse)', () => {
    const r = [first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-15' })];
    assert.deepEqual(dates(r, '2026-01-01', '2027-12-31', '2027-03-15'), [
      '2027-01-15',
      '2027-02-15',
      '2027-03-15',
    ]);
  });

  it('période lointaine : calcule sans parcourir tout l’historique', () => {
    const r = [first({ cycleUnit: 'week', cycleInterval: 2, anchorDate: '1990-01-01' })];
    const got = dates(r, '2027-01-01', '2027-01-31');
    assert.equal(got.length, 2);
    assert.ok(got.every((d) => d >= '2027-01-01' && d <= '2027-01-31'));
  });
});

describe('révisions', () => {
  it('changement de prix : montant de la dernière révision applicable', () => {
    const r: RevisionData[] = [
      first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-05' }, 1000),
      { effectiveFrom: '2027-03-01', amountCents: 1500, schedule: null },
    ];
    const got = occurrencesBetween(r, null, '2027-01-01', '2027-03-31');
    assert.deepEqual(got, [
      { date: '2027-01-05', amountCents: 1000 },
      { date: '2027-02-05', amountCents: 1000 },
      { date: '2027-03-05', amountCents: 1500 },
    ]);
  });

  it('changement de prix sur une ancre au 31 : les fins de mois restent', () => {
    const r: RevisionData[] = [
      first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-31' }, 1000),
      { effectiveFrom: '2027-03-01', amountCents: 1200, schedule: null },
    ];
    assert.deepEqual(dates(r, '2027-01-01', '2027-04-30'), [
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });

  it('nouvelle périodicité : rien entre effectiveFrom et la nouvelle ancre', () => {
    const r: RevisionData[] = [
      first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-10' }, 1000),
      {
        effectiveFrom: '2027-03-01',
        amountCents: 9000,
        schedule: { cycleUnit: 'year', cycleInterval: 1, anchorDate: '2027-04-01' },
      },
    ];
    assert.deepEqual(occurrencesBetween(r, null, '2027-01-01', '2028-04-30'), [
      { date: '2027-01-10', amountCents: 1000 },
      { date: '2027-02-10', amountCents: 1000 },
      { date: '2027-04-01', amountCents: 9000 },
      { date: '2028-04-01', amountCents: 9000 },
    ]);
    assert.equal(currentSchedule(r, '2027-02-01').cycleUnit, 'month');
    assert.equal(currentSchedule(r, '2027-03-01').cycleUnit, 'year');
  });

  it('périodicité à venir : la première est en vigueur', () => {
    const r = [first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2030-01-01' })];
    assert.equal(currentSchedule(r, '2027-01-01').anchorDate, '2030-01-01');
  });

  it('prochaine échéance : aujourd’hui inclus, null après la fin', () => {
    const r = [first({ cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-15' })];
    assert.deepEqual(nextOccurrence(r, null, '2027-02-15'), { date: '2027-02-15', amountCents: 1000 });
    assert.deepEqual(nextOccurrence(r, null, '2027-02-16'), { date: '2027-03-15', amountCents: 1000 });
    assert.equal(nextOccurrence(r, '2027-02-15', '2027-02-16'), null);
  });
});

describe('fuseau du foyer', () => {
  it('à 2027-01-31T23:30:00Z, un foyer Europe/Paris est le 01/02', () => {
    const now = new Date('2027-01-31T23:30:00Z');
    assert.equal(todayIn('Europe/Paris', now), '2027-02-01');
    assert.equal(todayIn('UTC', now), '2027-01-31');
  });
});

// #73 : au-delà de 9999-12-31, une date « 10000-… » se classait avant « 9999-… » en texte et la
// boucle ne s'arrêtait plus. Calcul lancé dans un worker : une boucle sans fin échoue au lieu de figer les tests.
describe('dates à la limite de 9999 (#73)', () => {
  const inWorker = (code: string) =>
    new Promise<unknown>((resolve, reject) => {
      const worker = new Worker(
        `import { workerData, parentPort } from 'node:worker_threads';
         const r = await import(workerData.url);
         parentPort.postMessage(JSON.parse(JSON.stringify((${code})(r))));`,
        {
          eval: true,
          workerData: { url: new URL('../src/recurrence.ts', import.meta.url).href },
          // Mémoire bornée : une boucle qui accumule échoue dans le worker, pas dans le processus de test.
          resourceLimits: { maxOldGenerationSizeMb: 64 },
        },
      );
      const timer = setTimeout(() => void worker.terminate().then(() => reject(new Error('boucle sans fin ou trop longue'))), 1000);
      worker.once('message', (value) => (clearTimeout(timer), void worker.terminate(), resolve(value)));
      worker.once('error', (error) => (clearTimeout(timer), reject(error)));
    });

  it('mensuel ancré fin 9999 : la dernière échéance, puis plus rien', async () => {
    const result = await inWorker(`(r) => {
      const rev = [{ effectiveFrom: '9999-11-15', amountCents: 100, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '9999-11-15' } }];
      return {
        dec: r.occurrencesBetween(rev, null, '9999-12-01', '9999-12-31').map((o) => o.date),
        next: r.nextOccurrence(rev, null, '9999-12-20'),
      };
    }`);
    assert.deepEqual(result, { dec: ['9999-12-15'], next: null });
  });

  it('hebdomadaire et annuel : idem, sans boucle', async () => {
    const result = await inWorker(`(r) => ['week', 'year'].map((cycleUnit) =>
      r.nextOccurrence([{ effectiveFrom: '9999-12-30', amountCents: 1, schedule: { cycleUnit, cycleInterval: 1, anchorDate: '9999-12-30' } }], null, '9999-12-31'))`);
    assert.deepEqual(result, [null, null]);
  });
});
