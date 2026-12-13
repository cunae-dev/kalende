// #57 : /api/health inchangé ; /api/ready distingue « base injoignable », sans détail interne.
import assert from 'node:assert/strict';
import { createServer, type Server, type Socket } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, it } from 'node:test';
import { createDb } from '../src/db.ts';
import { testApp } from './helpers.ts';

describe('/api/ready (#57)', () => {
  it('base joignable : 200 { status: "ok" } ; /api/health toujours 200', async () => {
    const app = await testApp();
    try {
      const ready = await app.inject({ url: '/api/ready' });
      assert.deepEqual([ready.statusCode, ready.json()], [200, { status: 'ok' }]);
      assert.deepEqual((await app.inject({ url: '/api/health' })).json(), { status: 'ok' });
    } finally {
      await app.close();
    }
  });

  it('base arrêtée (connexion refusée) : 503 sans détail interne ; /api/health reste 200', async () => {
    // Port fermé : rien n'écoute.
    const app = await testApp({ db: createDb('postgres://kalende@127.0.0.1:1/kalende'), mail: null });
    try {
      const ready = await app.inject({ url: '/api/ready' });
      assert.equal(ready.statusCode, 503);
      assert.deepEqual(ready.json(), { status: 'unavailable' });
      assert.equal(ready.headers['retry-after'], '5');
      assert.doesNotMatch(ready.body, /ECONNREFUSED|127\.0\.0\.1|postgres|kalende@/i);
      assert.equal((await app.inject({ url: '/api/health' })).statusCode, 200);
    } finally {
      await app.close();
    }
  });

  describe('base figée (accepte la connexion, ne répond jamais)', () => {
    let silent: Server;
    let port = 0;
    const sockets = new Set<Socket>();
    before(async () => {
      silent = createServer((socket) => {
        sockets.add(socket);
        socket.resume();
      });
      await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
      port = (silent.address() as { port: number }).port;
    });
    after(() => {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve) => { silent.close(() => resolve()); });
    });

    it('503 dans le délai réglé, au lieu d’attendre la base', async () => {
      const app = await testApp({ db: createDb(`postgres://kalende@127.0.0.1:${port}/kalende`), mail: null, readyTimeoutMs: 300 });
      const started = Date.now();
      const ready = await app.inject({ url: '/api/ready' });
      assert.equal(ready.statusCode, 503);
      assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
      const socket = [...sockets][0];
      assert.ok(socket, 'la sonde a ouvert une connexion');
      try {
        const closed = once(socket, 'close').then(() => true);
        assert.equal(await Promise.race([closed, delay(6500, false, { ref: false })]), true);
      } finally {
        socket.destroy();
        await app.close();
      }
    });
  });
});
