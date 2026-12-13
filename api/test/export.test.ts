// #100 : export CSV des abonnements et revenus, foyer de la session seulement, sans formule exécutable.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { csvCell } from '../src/routes/export.ts';
import { setupAdmin, testApp, type Auth } from './helpers.ts';

/** Lignes et cellules d'un CSV entièrement entre guillemets. */
const parse = (body: string, sep: string) =>
  body
    .replace(/^\uFEFF/, '')
    .split('\r\n')
    .filter(Boolean)
    .map((line) => [...line.matchAll(new RegExp(`"((?:[^"]|"")*)"(?:${sep}|$)`, 'g'))].map((m) => (m[1] as string).replace(/""/g, '"')));

describe('cellule CSV (#100)', () => {
  it('formules neutralisées (= + - @ tabulation retour), guillemets doublés', () => {
    assert.equal(csvCell('=1+1'), `"'=1+1"`);
    assert.equal(csvCell('+33 6 00'), `"'+33 6 00"`);
    assert.equal(csvCell('-2'), `"'-2"`);
    assert.equal(csvCell('@SUM(A1)'), `"'@SUM(A1)"`);
    assert.equal(csvCell('\tx'), `"'\tx"`);
    assert.equal(csvCell('\rx'), `"'\rx"`);
    assert.equal(csvCell('Dit "bonjour"'), '"Dit ""bonjour"""');
    assert.equal(csvCell('Électricité'), '"Électricité"');
    assert.equal(csvCell(null), '""');
    assert.equal(csvCell(12), '"12"');
  });
});

describe('GET /export/entries.csv (#100)', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let admin: Auth;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    const categories = (await app.inject({ url: '/api/v1/references/categories', headers: admin })).json();
    const electricity = categories.find((c: { name: string }) => c.name === 'Électricité').id;
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: admin, payload });
    await post('/api/v1/commitments', { name: 'Électricité', categoryId: electricity, notes: 'Contrat "bleu"', billing: { amountCents: 8450, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-08' } } });
    await post('/api/v1/commitments', { name: '=HYPERLINK("https://exemple.test";"x")', billing: { amountCents: 100, schedule: { cycleUnit: 'year', cycleInterval: 2, anchorDate: '2027-03-01' } } });
    await post('/api/v1/commitments', { name: 'Déplacement pro', professional: true, billing: { amountCents: 2000, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-01' } } });
    const typeId = (await app.inject({ url: '/api/v1/references/income-types', headers: admin })).json()[0].id;
    await post('/api/v1/incomes', { name: 'Salaire', incomeTypeId: typeId, beneficiaryName: 'Zoé', billing: { amountCents: 250_000, schedule: { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-28' } } });
  });
  after(() => app.close());

  it('fichier CSV UTF-8 avec BOM, en pièce jointe, en-têtes dans la langue du compte', async () => {
    const response = await app.inject({ url: '/api/v1/export/entries.csv', headers: admin });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['content-type'], 'text/csv; charset=utf-8');
    assert.match(String(response.headers['content-disposition']), /^attachment; filename="kalende-\d{4}-\d{2}-\d{2}\.csv"$/);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.ok(response.body.startsWith('\uFEFF'));
    const rows = parse(response.body, ';');
    assert.deepEqual(rows[0]?.slice(0, 4), ['Type', 'Nom', 'Montant actuel', 'Devise']);
    assert.equal(rows.length, 5, '4 entrées et l’en-tête');
    const elec = rows.find((r) => r[1] === 'Électricité') as string[];
    assert.deepEqual([elec[0], elec[2], elec[3], elec[4], elec[5], elec[10], elec[14]], ['Abonnement', '84,50', 'EUR', 'mois', '1', 'Électricité', 'Contrat "bleu"']);
    const income = rows.find((r) => r[1] === 'Salaire') as string[];
    assert.deepEqual([income[0], income[2], income[12], income[13]], ['Revenu', '2500,00', 'Allocations', 'Zoé']);
  });

  it('une formule saisie dans un nom ne s’exécute pas dans un tableur', async () => {
    const body = (await app.inject({ url: '/api/v1/export/entries.csv', headers: admin })).body;
    assert.ok(body.includes(`"'=HYPERLINK(""https://exemple.test"";""x"")"`), body);
    for (const row of parse(body, ';')) for (const cell of row) assert.doesNotMatch(cell, /^[=+\-@\t\r]/, cell);
  });

  it('?separator=comma : virgules et point décimal', async () => {
    const rows = parse((await app.inject({ url: '/api/v1/export/entries.csv?separator=comma', headers: admin })).body, ',');
    assert.equal((rows.find((r) => r[1] === 'Électricité') as string[])[2], '84.50');
    assert.equal((await app.inject({ url: '/api/v1/export/entries.csv?separator=tab', headers: admin })).statusCode, 422);
  });

  it('compte en anglais : en-têtes et mots en anglais', async () => {
    await app.inject({ method: 'PATCH', url: '/api/v1/auth/me', headers: admin, payload: { locale: 'en' } });
    const rows = parse((await app.inject({ url: '/api/v1/export/entries.csv', headers: admin })).body, ';');
    assert.deepEqual(rows[0]?.slice(0, 3), ['Type', 'Name', 'Current amount']);
    assert.equal((rows.find((r) => r[1] === 'Salaire') as string[])[0], 'Income');
    await app.inject({ method: 'PATCH', url: '/api/v1/auth/me', headers: admin, payload: { locale: null } });
  });

  it('option pro/perso active : colonne Périmètre et valeurs Pro/Perso', async () => {
    await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { proEnabled: true } });
    const rows = parse((await app.inject({ url: '/api/v1/export/entries.csv', headers: admin })).body, ';');
    assert.equal(rows[0]?.[1], 'Périmètre');
    assert.equal((rows.find((r) => r[2] === 'Déplacement pro') as string[])[1], 'Pro');
    assert.equal((rows.find((r) => r[2] === 'Électricité') as string[])[1], 'Perso');
    await app.inject({ method: 'PATCH', url: '/api/v1/household', headers: admin, payload: { proEnabled: false } });
  });

  it('foyer de la session seulement ; 401 sans session', async () => {
    const other = await setupAdmin(app, 'autre@exemple.test', 'Autre');
    const rows = parse((await app.inject({ url: '/api/v1/export/entries.csv', headers: other })).body, ';');
    assert.equal(rows.length, 1, 'en-tête seul');
    assert.equal((await app.inject({ url: '/api/v1/export/entries.csv' })).statusCode, 401);
  });
});
