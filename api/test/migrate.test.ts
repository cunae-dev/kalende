import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { createDb, type Db } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';
import { freshDb } from './helpers.ts';

describe('migrations au démarrage', () => {
  let db: Db;
  before(async () => {
    db = await freshDb();
  });
  after(() => db.end());

  it('crée le schéma sur une base vide, puis ne rejoue rien', async () => {
    const { rows } = await db.query("SELECT to_regclass('public.recurring_entry') AS t");
    assert.equal(rows[0].t, 'recurring_entry');
    assert.deepEqual(await migrate(db), []);
  });

  it('deux démarrages simultanés ne migrent qu’une fois', async () => {
    const [a, b] = await Promise.all([migrate(db), migrate(db)]);
    assert.deepEqual([...a, ...b], []);
  });

  it('annule une migration en échec et la signale par son nom', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kalende-migr-'));
    try {
      await writeFile(join(dir, '001_ok.sql'), 'CREATE TABLE essai_ok (id int)');
      await writeFile(join(dir, '002_ko.sql'), 'CREATE TABLE essai_ko (id int); SELECT * FROM absente');
      const url = pathToFileURL(dir + '/');
      await assert.rejects(migrate(db, url), /002_ko\.sql/);
      const { rows } = await db.query(
        "SELECT to_regclass('public.essai_ok') AS ok, to_regclass('public.essai_ko') AS ko",
      );
      assert.equal(rows[0].ok, 'essai_ok');
      assert.equal(rows[0].ko, null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuse de démarrer sans DATABASE_URL, avec un message clair', () => {
    assert.throws(() => createDb(undefined), /DATABASE_URL absente/);
  });

  it('renvoie les dates civiles en texte, sans fuseau', async () => {
    const { rows } = await db.query("SELECT DATE '2027-01-31' AS d, 1000000000000::bigint AS n");
    assert.equal(rows[0].d, '2027-01-31');
    assert.equal(rows[0].n, 1_000_000_000_000);
  });
});
