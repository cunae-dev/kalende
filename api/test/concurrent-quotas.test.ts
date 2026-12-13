import assert from 'node:assert/strict';
import { it } from 'node:test';
import { LIMITS } from '../src/limits.ts';
import { MAX_TOKENS_PER_ACCOUNT } from '../src/routes/tokens.ts';
import { setupAdmin, testApp } from './helpers.ts';

it('les deux dernières créations concurrentes partagent le plafond de la ressource', async () => {
  const app = await testApp();
  try {
    const headers = await setupAdmin(app);
    const { rows: [user] } = await app.db.query('SELECT id, household_id FROM app_user LIMIT 1');
    await app.db.query(
      "INSERT INTO payment_method (household_id, name) SELECT $1, 'Référence ' || n FROM generate_series(1, $2) n",
      [user.household_id, LIMITS.references - 1],
    );
    await app.db.query(
      "INSERT INTO api_token (user_id, name, token_hash, scope) SELECT $1, 'Jeton ' || n, gen_random_uuid()::text, 'read' FROM generate_series(1, $2) n",
      [user.id, MAX_TOKENS_PER_ACCOUNT - 1],
    );
    for (const [url, fields] of [['/api/v1/references/payment-methods', {}], ['/api/v1/auth/tokens', { scope: 'read' }]] as const) {
      const results = await Promise.all(['Premier', 'Second'].map((name) =>
        app.inject({ method: 'POST', url, headers, payload: { name, ...fields } }),
      ));
      assert.deepEqual(results.map((response) => response.statusCode).sort(), [201, 409]);
      assert.equal(results.find((response) => response.statusCode === 409)?.json().code, 'limit_reached');
    }
    assert.equal((await app.inject({ url: '/api/v1/references/payment-methods', headers })).json().length, LIMITS.references);
    assert.equal((await app.inject({ url: '/api/v1/auth/tokens', headers })).json().length, MAX_TOKENS_PER_ACCOUNT);
  } finally {
    await app.close();
  }
});
