import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLatestRequest } from '../src/latest-request.ts';

for (const outcome of ['success', 'failure']) {
  test(`une requête précédente ne modifie plus le bilan ou le calendrier (${outcome})`, async () => {
    const requests = createLatestRequest();
    const updates = [];
    async function load(promise) {
      const isCurrent = requests.start();
      try {
        const period = await promise;
        if (isCurrent()) updates.push(period);
      } catch {
        if (isCurrent()) updates.push('error');
      } finally {
        if (isCurrent()) updates.push('ready');
      }
    }

    const slow = Promise.withResolvers();
    const previous = load(slow.promise);
    await load(Promise.resolve('new period'));
    if (outcome === 'failure') slow.reject(new Error('offline'));
    else slow.resolve('old period');
    await previous;

    assert.deepEqual(updates, ['new period', 'ready']);
  });
}

test('la fermeture d’un écran invalide la requête en cours', () => {
  const requests = createLatestRequest();
  const pending = requests.start();
  requests.invalidate();
  assert.equal(pending(), false);
  assert.equal(requests.start()(), true);
});
