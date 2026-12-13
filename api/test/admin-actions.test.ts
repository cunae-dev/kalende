// #112 : purge des données du foyer et suppression de son propre compte.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, PASSWORD, PNG_HEADER, setupAdmin, testApp, type Auth } from './helpers.ts';

const monthly = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' };

describe('administration : purge et suppression (#112)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  let member: Auth;
  let memberId: string;
  let commitmentId: string;
  let incomeId: string;

  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    member = await createUser(app, 'membre');
    memberId = (await app.inject({ url: '/api/v1/auth/me', headers: member })).json().id;
    const incomeTypeId = (await app.inject({ url: '/api/v1/references/income-types', headers: admin })).json()[0].id;
    commitmentId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/commitments',
        headers: admin,
        payload: { name: 'Internet', billing: { amountCents: 3000, schedule: monthly } },
      })
    ).json().id;
    await app.inject({
      method: 'PUT',
      url: `/api/v1/commitments/${commitmentId}/icon`,
      headers: { ...admin, 'content-type': 'image/png' },
      payload: PNG_HEADER,
    });
    incomeId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/incomes',
        headers: admin,
        payload: { name: 'Salaire membre', userId: memberId, incomeTypeId, billing: { amountCents: 200_000, schedule: monthly } },
      })
    ).json().id;
    assert.ok(commitmentId && incomeId);
  });
  after(() => app.close());

  const purge = (headers: Auth, confirm = 'Maison', password = PASSWORD) =>
    app.inject({ method: 'POST', url: '/api/v1/household/purge', headers, payload: { confirm, password } });
  const count = async (table: string) =>
    (await app.db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n as number;

  it('purge : admin seulement, confirmation exacte, jeton d’API refusé ; rien n’est touché avant', async () => {
    assert.equal((await purge(member)).statusCode, 403);
    const wrongPassword = await purge(admin, 'Maison', 'mauvais mot de passe');
    assert.equal(wrongPassword.statusCode, 422);
    assert.equal(wrongPassword.json().errors[0].code, 'invalid_password');
    assert.equal((await purge(admin, 'Autre nom')).statusCode, 422);
    assert.equal((await purge(admin, 'Autre nom')).json().errors[0].code, 'confirmation_mismatch');
    const token = (
      await app.inject({ method: 'POST', url: '/api/v1/auth/tokens', headers: admin, payload: { name: 'Script', scope: 'write' } })
    ).json().token;
    const byToken = await purge({ authorization: `Bearer ${token}` });
    assert.equal(byToken.statusCode, 403);
    assert.equal(byToken.json().code, 'token_forbidden');
    assert.equal(await count('recurring_entry'), 2);
    assert.equal(await count('commitment_icon'), 1);
  });

  it('purge : vide les données financières, garde le foyer, les comptes et les sessions', async () => {
    const renamed = await app.inject({
      method: 'PATCH',
      url: '/api/v1/household',
      headers: admin,
      payload: { name: '  Maison de l’Érable  ' },
    });
    assert.equal(renamed.statusCode, 200, renamed.body);
    const response = await purge(admin, 'Maison de l’Érable'.normalize('NFD'));
    assert.equal(response.statusCode, 204, response.body);
    for (const table of ['recurring_entry', 'revision', 'commitment_icon', 'category', 'payment_method', 'income_type']) {
      assert.equal(await count(table), 0, table);
    }
    assert.equal(await count('household'), 1);
    assert.equal(await count('app_user'), 2);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: admin })).statusCode, 200);
    assert.equal((await app.inject({ url: '/api/v1/household', headers: admin })).statusCode, 200);
  });

  it('suppression : mauvais mot de passe, jeton d’API, ou non-admin qui demande le foyer : refusés', async () => {
    const wrong = await app.inject({ method: 'DELETE', url: '/api/v1/auth/me', headers: member, payload: { password: 'mauvais mot de passe' } });
    assert.equal(wrong.statusCode, 422);
    assert.equal(wrong.json().errors[0].code, 'invalid_password');
    const token = (
      await app.inject({ method: 'POST', url: '/api/v1/auth/tokens', headers: member, payload: { name: 'Script', scope: 'write' } })
    ).json().token;
    const byToken = await app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { password: PASSWORD },
    });
    assert.equal(byToken.statusCode, 403);
    assert.equal(byToken.json().code, 'token_forbidden');
    const house = await app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/me',
      headers: member,
      payload: { password: PASSWORD, deleteHousehold: true },
    });
    assert.equal(house.statusCode, 403);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: member })).statusCode, 200);
  });

  it('suppression d’un membre : ses revenus liés partent avec lui, le foyer reste', async () => {
    const incomeTypeId = (
      await app.inject({ method: 'POST', url: '/api/v1/references/income-types', headers: admin, payload: { name: 'Salaire' } })
    ).json().id;
    incomeId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/incomes',
        headers: admin,
        payload: { name: 'Salaire membre', userId: memberId, incomeTypeId, billing: { amountCents: 200_000, schedule: monthly } },
      })
    ).json().id;
    const response = await app.inject({ method: 'DELETE', url: '/api/v1/auth/me', headers: member, payload: { password: PASSWORD } });
    assert.equal(response.statusCode, 204, response.body);
    assert.equal((await app.db.query('SELECT 1 FROM recurring_entry WHERE id = $1', [incomeId])).rowCount, 0);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: member })).statusCode, 401);
    assert.equal((await count('household')), 1);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: admin })).statusCode, 200);
  });

  it('dernier membre : son compte emporte le foyer', async () => {
    const solo = await setupAdmin(app, 'solo@exemple.test', 'Solo');
    const soloHousehold = (await app.inject({ url: '/api/v1/household', headers: solo })).json().name;
    assert.equal(soloHousehold, 'Solo');
    const response = await app.inject({ method: 'DELETE', url: '/api/v1/auth/me', headers: solo, payload: { password: PASSWORD } });
    assert.equal(response.statusCode, 204, response.body);
    assert.equal((await app.db.query("SELECT 1 FROM household WHERE name = 'Solo'")).rowCount, 0);
    assert.equal((await count('household')), 1, 'le foyer principal reste');
  });

  it('dernier admin avec d’autres membres : refus, puis suppression du foyer sur demande', async () => {
    const other = await createUser(app, 'autre');
    assert.equal((await app.inject({ method: 'DELETE', url: '/api/v1/auth/me', headers: admin, payload: { password: PASSWORD } })).json().code, 'last_admin');
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/me',
      headers: admin,
      payload: { password: PASSWORD, deleteHousehold: true },
    });
    assert.equal(response.statusCode, 204, response.body);
    assert.equal((await count('household')), 0);
    assert.equal((await count('app_user')), 0);
    assert.equal((await app.inject({ url: '/api/v1/auth/me', headers: other })).statusCode, 401);
  });
});
