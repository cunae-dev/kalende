// Le mode est noté en base au premier démarrage 0.4 et ne change plus (#59).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { createDb, type Db } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';
import { prepareDatabase } from '../src/startup.ts';
import { base03 } from './old-bases.ts';

const SERVER = new URL('../src/server.ts', import.meta.url).pathname;

const emptyBase = async (): Promise<Db> => {
  const db = createDb(process.env.DATABASE_URL);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  return db;
};
const recorded = async (db: Db) => (await db.query('SELECT mode FROM instance')).rows.map((row) => row.mode);

/** Tout le contenu de la base, structure des colonnes comprise : rien ne doit bouger après un refus. */
async function snapshot(db: Db) {
  const columns = await db.query(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2",
  );
  const tables = [...new Set(columns.rows.map((row) => row.table_name as string))];
  const rows: Record<string, string[]> = {};
  for (const table of tables) {
    rows[table] = (await db.query(`SELECT t::text AS row FROM "${table}" t ORDER BY 1`)).rows.map((r) => r.row);
  }
  return { columns: columns.rows, rows };
}

const mismatch = (asked: string, kept: string) =>
  new RegExp(`KALENDE_MODE=${asked} refusé.*enregistrée en mode ${kept}.*Rien n’a été modifié`, 's');

describe('mode noté en base', () => {
  let db: Db;
  after(() => db?.end());
  const fresh = async () => {
    await db?.end();
    db = await emptyBase();
  };

  it('base neuve sans variable : selfhost noté, service ensuite refusé', async () => {
    await fresh();
    assert.equal(await prepareDatabase(db, undefined), 'standalone');
    assert.deepEqual(await recorded(db), ['standalone']);
    const before = await snapshot(db);
    await assert.rejects(prepareDatabase(db, 'multi'), mismatch('multi', 'standalone'));
    assert.deepEqual(await snapshot(db), before);
    assert.equal(await prepareDatabase(db, 'standalone'), 'standalone');
  });

  it('base neuve en service : variable retirée, le mode reste service', async () => {
    await fresh();
    assert.equal(await prepareDatabase(db, 'multi'), 'multi');
    for (const raw of [undefined, '', '  ', 'multi']) assert.equal(await prepareDatabase(db, raw), 'multi');
    assert.deepEqual(await recorded(db), ['multi']);
    await assert.rejects(prepareDatabase(db, 'saas'), /KALENDE_MODE=saas refusé/);
  });

  it('service venu de la 0.3 : variable retirée après la mise à jour, aucun pseudo écrit', async () => {
    await db?.end();
    db = await base03();
    await prepareDatabase(db, 'multi');
    const before = await snapshot(db);
    assert.equal(await prepareDatabase(db, undefined), 'multi');
    assert.deepEqual(await snapshot(db), before);
    const { rows } = await db.query('SELECT username FROM app_user WHERE username IS NOT NULL');
    assert.deepEqual(rows, [{ username: 'ninon' }]);
  });

  it('variable inversée : refus avant toute écriture, migrations en attente comprises', async () => {
    await db?.end();
    db = await base03();
    await prepareDatabase(db, 'multi');
    // Une étape rejouable marquée non faite : un démarrage accepté la rejouerait.
    await db.query("DELETE FROM schema_migration WHERE name = '004_references_par_defaut'");
    await db.query('DELETE FROM category');
    const before = await snapshot(db);
    await assert.rejects(prepareDatabase(db, 'standalone'), mismatch('standalone', 'multi'));
    assert.deepEqual(await snapshot(db), before);
    assert.equal(await prepareDatabase(db, undefined), 'multi');
    assert.notDeepEqual(await snapshot(db), before);
  });

  it('base 0.3 sans variable : toujours refusée, même migrée mais sans mode noté', async () => {
    await db?.end();
    db = await base03();
    await assert.rejects(prepareDatabase(db, undefined), /KALENDE_MODE absente sur une base 0\.3/);
    // Arrêt entre la migration et l'écriture du mode : ne pas retomber en selfhost.
    await migrate(db);
    await assert.rejects(prepareDatabase(db, undefined), /KALENDE_MODE absente/);
    assert.deepEqual(await recorded(db), []);
    assert.equal(await prepareDatabase(db, 'multi'), 'multi');
  });

  it('inscription ouverte : jugée sur le mode noté, et avant toute écriture', async () => {
    await fresh();
    await assert.rejects(prepareDatabase(db, undefined, true), /KALENDE_SIGNUP=open refusé/);
    assert.equal((await db.query("SELECT to_regclass('schema_migration') AS t")).rows[0].t, null);
    await prepareDatabase(db, 'multi');
    assert.equal(await prepareDatabase(db, undefined, true), 'multi');
  });
});

/** Lance le vrai serveur ; rend son adresse, ou le code et les messages s'il refuse de démarrer. */
function start(env: Record<string, string>) {
  const child = spawn(process.execPath, [SERVER], {
    env: { PATH: process.env.PATH, DATABASE_URL: process.env.DATABASE_URL, PORT: '0', ...env },
  });
  let output = '';
  const exited = new Promise<number | null>((resolve) => child.on('close', resolve));
  const ready = new Promise<{ url?: string; code?: number | null; output: () => string; stop: () => Promise<unknown> }>(
    (resolve) => {
      const result = { output: () => output, stop: () => (child.kill(), exited) };
      const read = (data: Buffer) => {
        output += String(data);
        const url = /Server listening at (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
        if (url) resolve({ ...result, url });
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      void exited.then((code) => resolve({ ...result, code }));
    },
  );
  return ready;
}

describe('démarrage du serveur avec un mode noté', { timeout: 60_000 }, () => {
  const smtp = {
    SMTP_HOST: 'smtp.invalid',
    SMTP_FROM: 'Kalende <ne-pas-repondre@exemple.test>',
    KALENDE_SECRET: 'secret-de-test-de-32-caracteres-au-moins',
    KALENDE_PUBLIC_URL: 'https://app.exemple.test',
  };
  before(async () => {
    const db = await emptyBase();
    await db.end();
  });
  const mode = async (url: string) => ((await (await fetch(`${url}/api/v1/meta`)).json()) as { mode: string }).mode;

  it('service, puis variable retirée : reste en service, inscription ouverte acceptée ; inversée : refus', async () => {
    const first = await start({ KALENDE_MODE: 'multi' });
    assert.equal(await mode(first.url as string), 'multi', first.output());
    await first.stop();

    const removed = await start({ KALENDE_SIGNUP: 'open', ...smtp });
    assert.ok(removed.url, removed.output());
    assert.equal(await mode(removed.url as string), 'multi');
    assert.doesNotMatch(removed.output(), /Code d'installation/);
    await removed.stop();

    const inverted = await start({ KALENDE_MODE: 'standalone' });
    assert.equal(inverted.url, undefined);
    assert.notEqual(inverted.code, 0);
    assert.match(inverted.output(), /KALENDE_MODE=standalone refusé : cette base est enregistrée en mode multi/);
    await inverted.stop();
  });
});

describe('démarrage avec un ancien nom de mode (#85)', { timeout: 60_000 }, () => {
  before(async () => {
    const db = await emptyBase();
    await db.end();
  });

  it('KALENDE_MODE=service : démarre en multi, avertissement au journal ; standalone ensuite refusé', async () => {
    const server = await start({ KALENDE_MODE: 'service' });
    assert.ok(server.url, server.output());
    const meta = (await (await fetch(`${server.url}/api/v1/meta`)).json()) as { mode: string };
    assert.equal(meta.mode, 'multi');
    assert.match(server.output(), /KALENDE_MODE=service est un ancien nom, encore accepté : indiquer KALENDE_MODE=multi/);
    await server.stop();

    const renamed = await start({ KALENDE_MODE: 'multi' });
    assert.ok(renamed.url, renamed.output());
    assert.doesNotMatch(renamed.output(), /ancien nom/);
    await renamed.stop();

    const other = await start({ KALENDE_MODE: 'selfhost' });
    assert.equal(other.url, undefined);
    assert.match(other.output(), /KALENDE_MODE=standalone refusé : cette base est enregistrée en mode multi/);
    await other.stop();
  });
});
