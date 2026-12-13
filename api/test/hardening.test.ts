// Revue de sécurité et de performance : en-têtes, purge des sessions, écritures de session, journaux.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { purge } from '../src/purge.ts';
import { setupAdmin, testApp, type Auth } from './helpers.ts';

describe('en-têtes de sécurité', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let webDir: string;
  before(async () => {
    webDir = await mkdtemp(join(tmpdir(), 'kalende-web-'));
    await writeFile(join(webDir, 'index.html'), '<!doctype html><title>Kalende</title>');
    app = await testApp({ webDir });
    admin = await setupAdmin(app);
  });
  after(async () => {
    await app.close();
    await rm(webDir, { recursive: true, force: true });
  });

  const common = (headers: Record<string, unknown>) => {
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['referrer-policy'], 'no-referrer');
    assert.equal(headers['x-frame-options'], 'DENY');
    assert.match(String(headers['content-security-policy']), /frame-ancestors 'none'/);
  };

  it('page du web : pas d’affichage dans un cadre, pas de référent', async () => {
    const response = await app.inject({ url: '/', headers: { accept: 'text/html' } });
    assert.equal(response.statusCode, 200);
    common(response.headers);
  });

  it('API : mêmes en-têtes, et réponses personnelles jamais gardées en cache', async () => {
    for (const response of [
      await app.inject({ url: '/api/v1/household', headers: admin }),
      await app.inject({ url: '/api/v1/household' }),
    ]) {
      common(response.headers);
      assert.equal(response.headers['cache-control'], 'no-store');
    }
  });

  it('icône : sa propre politique de cache et de contenu est gardée', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/commitments',
      headers: admin,
      payload: { name: 'Vidéo', billing: { amountCents: 100, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } } },
    });
    const id = created.json().id;
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    await app.inject({ method: 'PUT', url: `/api/v1/commitments/${id}/icon`, headers: { ...admin, 'content-type': 'image/png' }, payload: png });
    const icon = await app.inject({ url: `/api/v1/commitments/${id}/icon`, headers: admin });
    assert.equal(icon.statusCode, 200);
    assert.equal(icon.headers['cache-control'], 'private, no-cache');
    assert.equal(icon.headers['content-security-policy'], "default-src 'none'; sandbox");
  });
});

describe('sessions', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
  });
  after(() => app.close());

  it('purge : les sessions expirées sont supprimées, les autres gardées', async () => {
    const { rows } = await app.db.query('SELECT user_id FROM session LIMIT 1');
    await app.db.query(
      "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, 'expiree', now() - interval '1 second')",
      [rows[0].user_id],
    );
    await purge(app.db);
    const left = await app.db.query("SELECT count(*)::int AS n FROM session WHERE token_hash = 'expiree'");
    assert.equal(left.rows[0].n, 0);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: admin })).statusCode, 200);
  });

  it('dernière utilisation : notée, mais pas réécrite à chaque requête', async () => {
    await app.db.query("UPDATE session SET last_used_at = now() - interval '1 hour'");
    await app.inject({ url: '/api/v1/auth/me', headers: admin });
    const first = (await app.db.query('SELECT last_used_at, xmin::text AS v FROM session')).rows[0];
    assert.ok(Date.now() - first.last_used_at.getTime() < 60_000, 'mise à jour après une heure');
    await app.inject({ url: '/api/v1/auth/me', headers: admin });
    const second = (await app.db.query('SELECT xmin::text AS v FROM session')).rows[0];
    assert.equal(second.v, first.v, 'aucune nouvelle écriture juste après');
  });
});

describe('journal des erreurs internes', () => {
  it('ni le détail ni les valeurs d’une erreur PostgreSQL', async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _encoding, done) => (lines.push(String(chunk)), done()) });
    const app = await testApp({ logger: { stream } });
    app.get('/api/boom', async () => {
      throw Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
        code: '23505',
        detail: 'Key (lower(email))=(personne@exemple.test) already exists.',
        where: 'SQL statement',
        parameters: ['personne@exemple.test'],
      });
    });
    const response = await app.inject({ url: '/api/boom' });
    await app.close();
    assert.equal(response.statusCode, 500);
    const log = lines.join('');
    assert.match(log, /erreur interne/);
    assert.match(log, /23505/);
    assert.doesNotMatch(log, /personne@exemple\.test/);
  });
});

describe('dates à la limite de 9999 par l’API (#73)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    for (const [cycleUnit, anchorDate] of [['month', '9999-11-15'], ['week', '9999-12-30'], ['year', '9999-12-31']]) {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/commitments',
        headers: admin,
        payload: { name: `Fin ${cycleUnit}`, billing: { amountCents: 100, schedule: { cycleUnit, cycleInterval: 1, anchorDate } } },
      });
      assert.equal(created.statusCode, 201);
    }
  });
  after(() => app.close());

  it('statistiques, échéances et liste répondent vite', async () => {
    const started = Date.now();
    const stats = await app.inject({ url: '/api/v1/stats/monthly?from=9999-12&to=9999-12', headers: admin });
    assert.equal(stats.statusCode, 200);
    assert.equal(stats.json()[0].expenseCents, 100 + 100 + 100, 'les trois échéances de décembre 9999');
    const occurrences = await app.inject({ url: '/api/v1/occurrences?from=9999-12-01&to=9999-12-31', headers: admin });
    assert.equal(occurrences.statusCode, 200);
    const list = await app.inject({ url: '/api/v1/commitments', headers: admin });
    assert.equal(list.statusCode, 200);
    assert.ok(Date.now() - started < 1000, `${Date.now() - started} ms`);
  });
});
