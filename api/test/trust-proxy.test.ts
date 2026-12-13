import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseTrustProxy, type TrustProxy } from '../src/trust-proxy.ts';
import { testApp } from './helpers.ts';

describe('TRUST_PROXY : lecture de la variable', () => {
  it('désactivée par défaut', () => {
    for (const value of [undefined, '', '  ', 'false']) assert.equal(parseTrustProxy(value), false);
  });

  it('liste d’adresses et de réseaux', () => {
    assert.deepEqual(parseTrustProxy('172.18.0.0/16, 10.0.0.5,::1'), ['172.18.0.0/16', '10.0.0.5', '::1']);
  });

  it('refuse true et un nombre de sauts (usurpables), avec un message', () => {
    for (const value of ['true', '0', '1', '2']) {
      assert.throws(() => parseTrustProxy(value), new RegExp(`TRUST_PROXY=${value} refusé`));
    }
  });

  it('refuse les valeurs invalides, avec un message', () => {
    for (const value of ['proxy', '10.0.0.1/33', '10.0.0/8', '10.0.0.1/8/1', '1.5']) {
      assert.throws(() => parseTrustProxy(value), /TRUST_PROXY/, value);
    }
  });
});

describe('limite d’essais de connexion derrière un proxy', () => {
  const PROXY = '172.18.0.2';
  async function attempt(app: Awaited<ReturnType<typeof testApp>>, remoteAddress: string, forwardedFor?: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress,
      headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {},
      payload: { identifier: 'personne@exemple.test', password: 'mauvais mot de passe' },
    });
    return response.statusCode;
  }

  it('désactivée : X-Forwarded-For ne permet pas de contourner la limite', async () => {
    const app = await testApp({ loginRateLimit: { max: 3, timeWindow: '1 minute' } });
    try {
      const statuses = [];
      for (const spoofed of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4']) {
        statuses.push(await attempt(app, '198.51.100.7', spoofed));
      }
      assert.deepEqual(statuses, [401, 401, 401, 429]);
    } finally {
      await app.close();
    }
  });

  it('désactivée derrière un proxy : tous les clients partagent la limite (cas corrigé)', async () => {
    const app = await testApp({ loginRateLimit: { max: 3, timeWindow: '1 minute' } });
    try {
      const statuses = [];
      for (const client of ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4']) {
        statuses.push(await attempt(app, PROXY, client));
      }
      assert.deepEqual(statuses, [401, 401, 401, 429]);
    } finally {
      await app.close();
    }
  });

  for (const [label, trustProxy] of [
    ['adresse du proxy', [PROXY]],
    ['réseau du proxy', ['172.18.0.0/16']],
  ] as [string, TrustProxy][]) {
    it(`${label} : chaque client a sa propre limite`, async () => {
      const app = await testApp({ trustProxy, loginRateLimit: { max: 3, timeWindow: '1 minute' } });
      try {
        const a = [];
        for (let i = 0; i < 3; i += 1) a.push(await attempt(app, PROXY, '203.0.113.1'));
        assert.deepEqual(a, [401, 401, 401]);
        // Un autre client derrière le même proxy n'est pas bloqué.
        assert.equal(await attempt(app, PROXY, '203.0.113.2'), 401);
        // Le premier client est bloqué.
        assert.equal(await attempt(app, PROXY, '203.0.113.1'), 429);
        // Il ne s'en sort pas en ajoutant une fausse adresse devant la vraie.
        assert.equal(await attempt(app, PROXY, '9.9.9.9, 203.0.113.1'), 429);
      } finally {
        await app.close();
      }
    });
  }

  it('liste d’adresses : un client hors proxy ne peut pas usurper X-Forwarded-For', async () => {
    const app = await testApp({ trustProxy: [PROXY], loginRateLimit: { max: 3, timeWindow: '1 minute' } });
    try {
      const statuses = [];
      for (const spoofed of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4']) {
        statuses.push(await attempt(app, '198.51.100.7', spoofed));
      }
      assert.deepEqual(statuses, [401, 401, 401, 429]);
    } finally {
      await app.close();
    }
  });

  it('limite aussi /auth/signup par client', async () => {
    const app = await testApp({ trustProxy: [PROXY], loginRateLimit: { max: 2, timeWindow: '1 minute' } });
    try {
      const setup = (client: string) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/auth/signup',
          remoteAddress: PROXY,
          headers: { 'x-forwarded-for': client },
          payload: {},
        });
      assert.equal((await setup('203.0.113.1')).statusCode, 422);
      assert.equal((await setup('203.0.113.1')).statusCode, 422);
      assert.equal((await setup('203.0.113.1')).statusCode, 429);
      assert.equal((await setup('203.0.113.2')).statusCode, 422);
    } finally {
      await app.close();
    }
  });
});
