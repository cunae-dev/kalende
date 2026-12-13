// #85 : modes standalone (défaut) et multi ; selfhost et service restent acceptés comme anciens noms.
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { Db } from '../src/db.ts';
import { aliasWarning, assertSignupAllowed, parseMode, parseModeValue } from '../src/mode.ts';
import { prepareDatabase } from '../src/startup.ts';
import { oldBase } from './old-bases.ts';

const V04 = ['001_initial.sql', '002_multi_foyer.sql', '003_jetons_mails.sql', '005_icone_abonnement.sql', '006_comptes.sql', '007_mode.sql'];

describe('KALENDE_MODE : nouveaux et anciens noms (#85)', () => {
  it('standalone par défaut, multi ; selfhost et service en alias signalés', () => {
    assert.deepEqual(parseModeValue(undefined), { mode: 'standalone', alias: null });
    assert.deepEqual(parseModeValue(' standalone '), { mode: 'standalone', alias: null });
    assert.deepEqual(parseModeValue('multi'), { mode: 'multi', alias: null });
    assert.deepEqual(parseModeValue('selfhost'), { mode: 'standalone', alias: 'selfhost' });
    assert.deepEqual(parseModeValue('service'), { mode: 'multi', alias: 'service' });
    assert.equal(aliasWarning(parseModeValue('multi')), null);
    assert.equal(aliasWarning(parseModeValue('service')), 'KALENDE_MODE=service est un ancien nom, encore accepté : indiquer KALENDE_MODE=multi.');
    assert.match(aliasWarning(parseModeValue('selfhost')) ?? '', /indiquer KALENDE_MODE=standalone/);
    for (const bad of ['Multi', 'mono', 'toString', '__proto__']) assert.throws(() => parseMode(bad), /standalone.*multi/, bad);
  });

  it('inscription ouverte : seulement en multi', () => {
    assert.doesNotThrow(() => assertSignupAllowed('multi', true));
    assert.throws(() => assertSignupAllowed('standalone', true), /KALENDE_MODE=multi/);
  });
});

for (const [old, renamed, other] of [['service', 'multi', 'standalone'], ['selfhost', 'standalone', 'multi']] as const) {
  describe(`base 0.4 notée « ${old} » (#85)`, () => {
    let db: Db | undefined;
    after(() => db?.end());
    const base04 = async () => {
      await db?.end();
      db = await oldBase(V04);
      await db.query('INSERT INTO instance (mode) VALUES ($1)', [old]);
      return db;
    };
    const recorded = async () => (await (db as Db).query('SELECT mode FROM instance')).rows.map((r) => r.mode);

    it(`KALENDE_MODE=${old} inchangée (instance 0.4 existante) : démarre en ${renamed}, base renommée`, async () => {
      await base04();
      assert.equal(await prepareDatabase(db as Db, old), renamed);
      assert.deepEqual(await recorded(), [renamed]);
      // Ensuite, ancien nom, nouveau nom ou variable absente : même mode.
      for (const value of [old, renamed, undefined]) assert.equal(await prepareDatabase(db as Db, value), renamed);
    });

    it(`nouveau nom ${renamed} sur la base pas encore migrée : accepté`, async () => {
      await base04();
      assert.equal(await prepareDatabase(db as Db, renamed), renamed);
    });

    it(`changer de mode reste refusé, sous l'ancien comme le nouveau nom, avant toute écriture`, async () => {
      await base04();
      const otherAlias = other === 'multi' ? 'service' : 'selfhost';
      for (const value of [other, otherAlias]) {
        await assert.rejects(prepareDatabase(db as Db, value), new RegExp(`enregistrée en mode ${renamed}.*Rien n’a été modifié`, 's'));
      }
      assert.deepEqual(await recorded(), [old], 'aucune migration appliquée après le refus');
    });
  });
}
