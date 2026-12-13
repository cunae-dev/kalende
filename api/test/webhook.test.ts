import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { createUser, PASSWORD, SECRET, setupAdmin, testApp, type Auth } from './helpers.ts';

import type { WebhookDelivery, WebhookPost } from '../src/webhook/transport.ts';

const url = '/api/v1/notifications/webhook';
const payload = { url: 'https://receiver.example.test/hook', active: true, events: { dueSoon: true, limitExceeded: true } };

it('la purge vide les envois en attente de son foyer et garde les autres foyers intacts', async () => {
  const { scanWebhooks } = await import('../src/webhook/delivery.ts');
  const app = await testApp({ webhookNetwork: { resolve: async () => [{ address: '93.184.216.34', family: 4 }] } });
  try {
    const first = await setupAdmin(app, 'premier@exemple.test');
    const other = await setupAdmin(app, 'second@exemple.test', 'Autre');
    for (const headers of [first, other]) {
      assert.equal((await app.inject({ method: 'PUT', url, headers, payload })).statusCode, 200);
      assert.equal((await app.inject({ method: 'POST', url: '/api/v1/commitments', headers, payload: {
        name: 'Échéance', billing: { amountCents: 500, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } },
      } })).statusCode, 201);
    }
    await scanWebhooks(app.db, new Date('2027-01-01T08:00:00Z'), 'test');
    const queued = async () => (await app.db.query(
      'SELECT h.name FROM notification_sent s JOIN household h ON h.id = s.household_id WHERE s.next_at IS NOT NULL ORDER BY h.name',
    )).rows.map((row) => row.name);
    assert.deepEqual(await queued(), ['Autre', 'Maison']);
    const response = await app.inject({ method: 'POST', url: '/api/v1/household/purge', headers: first, payload: { confirm: 'Maison', password: PASSWORD } });
    assert.equal(response.statusCode, 204, response.body);
    assert.deepEqual(await queued(), ['Autre']);
    assert.equal((await app.inject({ url, headers: first })).json().active, true);
  } finally {
    await app.close();
  }
});


describe('configuration du webhook', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let headers: Auth;
  let now = new Date('2027-01-01T07:59:00Z');
  let answers = [{ address: '93.184.216.34', family: 4 }];
  let status = 200;
  const posts: WebhookPost[] = [];
  const network = {
    allowPrivate: true,
    resolve: async () => answers,
    post: async (post: WebhookPost) => {
      posts.push(post);
      return status;
    },
  };

  before(async () => {
    app = await testApp({ now: () => now, webhookNetwork: network });
    headers = await setupAdmin(app);
  });
  after(() => app.close());

  it('refuse HTTP et les destinations privées', async () => {
    for (const target of [
      'http://example.test', 'https://10.0.0.1', 'https://[::ffff:7f00:1]', 'https://[fe80::1]', 'https://100.64.0.3',
      'https://receiver.example.test:8443', 'https://user:secret@receiver.example.test',
    ]) {
      const result = await app.inject({ method: 'PUT', url, headers, payload: { ...payload, url: target } });
      assert.equal(result.statusCode, 422, target);
    }
  });

  it('exige une session administrateur', async () => {
    const member = await createUser(app);
    assert.equal((await app.inject({ url, headers: member })).statusCode, 403);
    for (const scope of ['read', 'write']) {
      const token = (await app.inject({
        method: 'POST', url: '/api/v1/auth/tokens', headers, payload: { name: 'Webhook', scope },
      })).json().token;
      for (const [method, suffix] of [['GET', ''], ['PUT', ''], ['DELETE', ''], ['POST', '/test']] as const) {
        const response = await app.inject({ method, url: url + suffix, headers: { authorization: `Bearer ${token}` } });
        assert.deepEqual([response.statusCode, response.json().code], [403, 'token_forbidden']);
      }
    }
  });


  const save = (extra: object = {}) => app.inject({ method: 'PUT', url, headers, payload: { ...payload, ...extra } });
  const send = () => app.inject({ method: 'POST', url: url + '/test', headers });
  const read = () => app.inject({ url, headers });
  const remove = () => app.inject({ method: 'DELETE', url, headers });

  it('chiffre, signe sur le corps exact, conserve puis efface le secret sans le rendre', async () => {
    assert.equal((await read()).body, 'null');
    const secret = 'signature-de-test';
    const created = await save({ secret });
    assert.equal(created.statusCode, 200, created.body);
    for (const response of [created, await read(), await save()]) {
      assert.equal(response.json().hasSecret, true);
      assert.equal(response.body.includes(secret), false);
    }
    const { rows } = await app.db.query('SELECT secret_ciphertext FROM notification_webhook');
    assert.ok(Buffer.isBuffer(rows[0].secret_ciphertext));
    assert.equal(rows[0].secret_ciphertext.includes(secret), false);
    const result = await send();
    assert.equal(result.statusCode, 200, result.body);
    assert.deepEqual({ ...result.json<WebhookDelivery>(), durationMs: 0 }, { ok: true, status: 200, durationMs: 0 });
    const post = posts.at(-1)!;
    const timestamp = Math.floor(now.valueOf() / 1000);
    const signature = createHmac('sha256', secret).update(`${timestamp}.${post.body}`).digest('hex');
    assert.equal(post.headers['X-Kalende-Signature'], `t=${timestamp},v1=${signature}`);
    assert.equal(post.headers['X-Kalende-Event'], 'test');
    assert.deepEqual(JSON.parse(post.body).household, { name: 'Maison' });
    assert.deepEqual((await read()).json().lastStatus, { at: now.toISOString(), code: 200, ok: true });
    assert.equal((await save({ secret: null })).json().hasSecret, false);
    assert.equal((await send()).json().ok, true);
    assert.equal(posts.at(-1)!.headers['X-Kalende-Signature'], undefined);
    assert.equal((await remove()).statusCode, 204);
    assert.equal((await read()).body, 'null');
  });

  it('bloque un hôte devenu privé et les réponses DNS mixtes, même avec l’option en multi', async () => {
    now = new Date('2027-01-01T08:01:00Z');
    assert.equal((await save()).statusCode, 200);
    const previousPosts = posts.length;
    const publicAnswers = answers;
    try {
      answers = [...publicAnswers, { address: 'fd00::7', family: 6 }];
      assert.equal((await save()).statusCode, 422);
      const response = await send();
      assert.equal(response.statusCode, 200, response.body);
      assert.deepEqual({ ...response.json<WebhookDelivery>(), durationMs: 0 }, { ok: false, status: null, durationMs: 0 });
      assert.equal(posts.length, previousPosts);
    } finally {
      answers = publicAnswers;
    }
  });

  it('partage le quota glissant de trois tests par foyer malgré les appels concurrents et la recréation', async () => {
    now = new Date('2027-01-01T08:03:00Z');
    assert.equal((await save()).statusCode, 200);
    const results = await Promise.all(Array.from({ length: 4 }, send));
    assert.deepEqual(results.map((response) => response.statusCode).sort(), [200, 200, 200, 429]);
    assert.equal((await remove()).statusCode, 204);
    assert.equal((await save()).statusCode, 200);
    assert.equal((await send()).statusCode, 429);
    now = new Date('2027-01-01T08:04:00Z');
    assert.equal((await send()).statusCode, 200);
  });

  it('regroupe les rappels à 09:00 locale, garde un seul dépassement par mois et arrête à trois tentatives', async () => {
    const { deliverWebhooks, scanWebhooks } = await import('../src/webhook/delivery.ts');
    const { webhookKey } = await import('../src/webhook/secret.ts');
    const opts = { network, key: webhookKey(SECRET), version: 'test' };
    await remove();
    now = new Date('2027-01-01T03:29:00Z');
    assert.equal((await save({ secret: 'signature-de-test' })).statusCode, 200);
    assert.equal((await app.inject({
      method: 'PATCH', url: '/api/v1/household', headers,
      payload: { monthlyLimitCents: 500, timezone: 'Asia/Kolkata', proEnabled: true },
    })).statusCode, 200);
    now = new Date('2027-01-01T03:29:00Z');
    for (const [name, anchorDate, amountCents, professional] of [
      ['Perso', '2027-01-02', 600, false], ['Pro', '2027-01-03', 800, true], ['Plus tard', '2027-01-29', 250, false],
    ] as const) {
      const result = await app.inject({
        method: 'POST', url: '/api/v1/commitments', headers,
        payload: { name, professional, billing: { amountCents, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate } } },
      });
      assert.equal(result.statusCode, 201, result.body);
    }
    const initial = posts.length;
    const scan = (at: string) => scanWebhooks(app.db, new Date(at), opts.version);
    const deliver = (at: string) => deliverWebhooks(app.db, new Date(at), opts);
    await scan('2027-01-01T03:29:00Z');
    await deliver('2027-01-01T03:29:00Z');
    const limit = JSON.parse(posts[initial]!.body);
    assert.equal(limit.event, 'limitExceeded');
    assert.equal(limit.month, '2027-01');
    assert.deepEqual(limit.totals, { expenseCents: 850, limitCents: 500 });
    assert.equal(posts.length, initial + 1);
    status = 503;
    const at = '2027-01-01T03:30:00Z';
    await Promise.all([scan(at), scan(at)]);
    await Promise.all([deliver(at), deliver(at)]);
    assert.equal(posts.length, initial + 2);
    const first = posts.at(-1)!;
    assert.equal(first.headers['X-Kalende-Event'], 'dueSoon');
    assert.deepEqual(JSON.parse(first.body).due, [
      { name: 'Perso', date: '2027-01-02', amountCents: 600, currency: 'EUR' },
      { name: 'Pro', date: '2027-01-03', amountCents: 800, currency: 'EUR' },
    ]);
    await scan('2027-01-01T03:31:00Z');
    await deliver('2027-01-01T03:34:59Z');
    assert.equal(posts.length, initial + 2);
    await deliver('2027-01-01T03:35:00Z');
    await deliver('2027-01-01T03:59:59Z');
    assert.equal(posts.length, initial + 3);
    await deliver('2027-01-01T04:00:00Z');
    await scan('2027-01-01T04:30:00Z');
    await deliver('2027-01-01T04:30:00Z');
    assert.equal(posts.length, initial + 4);
    assert.ok(first.headers['Idempotency-Key']);
    assert.ok(posts.slice(initial + 1).every((post) => post.headers['Idempotency-Key'] === first.headers['Idempotency-Key']));
    assert.deepEqual((await read()).json().lastStatus, { at: '2027-01-01T04:00:00.000Z', code: 503, ok: false });
    status = 200;
    await scan('2027-01-02T03:30:00Z');
    await deliver('2027-01-02T03:30:00Z');
    assert.equal(posts.length, initial + 5);
    assert.notEqual(posts.at(-1)!.headers['Idempotency-Key'], first.headers['Idempotency-Key']);
  });
});

describe('rappels avec un fuseau à décalage fixe', () => {
  for (const [timezone, dueAt] of [
    ['+05:30', '2027-01-01T03:30:00Z'],
    ['+0530', '2027-01-01T03:30:00Z'],
    ['-03', '2027-01-01T12:00:00Z'],
    ['−00:30', '2027-01-01T09:30:00Z'],
  ] as const) {
    it(`planifie le rappel à 09:00 pour ${timezone}`, async () => {
      const { scanWebhooks } = await import('../src/webhook/delivery.ts');
      const app = await testApp({ webhookNetwork: { resolve: async () => [{ address: '93.184.216.34', family: 4 }] } });
      try {
        const headers = await setupAdmin(app);
        assert.equal((await app.inject({ method: 'PATCH', url: '/api/v1/household', headers, payload: { timezone } })).statusCode, 200);
        assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { ...payload, events: { dueSoon: true, limitExceeded: false } } })).statusCode, 200);
        assert.equal((await app.inject({ method: 'POST', url: '/api/v1/commitments', headers, payload: {
          name: 'Échéance', billing: { amountCents: 500, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } },
        } })).statusCode, 201);
        await scanWebhooks(app.db, new Date(dueAt), 'test');
        const { rows } = await app.db.query("SELECT period FROM notification_sent WHERE event = 'dueSoon'");
        assert.deepEqual(rows.map((row) => row.period), ['2027-01-01']);
      } finally {
        await app.close();
      }
    });
  }
});
