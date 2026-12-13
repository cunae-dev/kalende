import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DEFAULT_ICON_MAX_BYTES, parseIconMaxBytes } from '../src/icons.ts';
import { createUser, setupAdmin, testApp, type Auth } from './helpers.ts';

// Signatures réelles suivies d'octets quelconques : l'API ne décode pas les images.
const bytes = (...parts: (string | number[])[]) =>
  Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
/** Boîte `ftyp` ISO : taille, marque principale, version, marques compatibles. */
const ftyp = (major: string, ...compatible: string[]) =>
  bytes([0, 0, 0, 16 + 4 * compatible.length], 'ftyp', major, [0, 0, 0, 0], compatible.join(''), 'donnees');

const PNG = bytes([0x89], 'PNG\r\n', [0x1a, 0x0a], 'donnees');
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], 'donnees');
const WEBP = bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ');
const AVIF = ftyp('avif', 'mif1', 'miaf');
const SVG = bytes('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const monthly = { cycleUnit: 'month', cycleInterval: 1, anchorDate: '2027-01-15' };
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

type App = Awaited<ReturnType<typeof testApp>>;

const createCommitment = async (app: App, auth: Auth, name = 'SFR'): Promise<string> =>
  (
    await app.inject({
      method: 'POST',
      url: '/api/v1/commitments',
      headers: auth,
      payload: { name, billing: { amountCents: 2000, schedule: monthly } },
    })
  ).json().id;

const iconUrl = (id: string) => `/api/v1/commitments/${id}/icon`;
const put = (app: App, auth: Auth, id: string, payload: Buffer, type?: string) =>
  app.inject({ method: 'PUT', url: iconUrl(id), headers: { ...auth, ...(type ? { 'content-type': type } : {}) }, payload });
const get = (app: App, auth: Auth, id: string, headers: Record<string, string> = {}) =>
  app.inject({ url: iconUrl(id), headers: { ...auth, ...headers } });
const del = (app: App, auth: Auth, id: string) => app.inject({ method: 'DELETE', url: iconUrl(id), headers: auth });
const stored = async (app: App) => (await app.db.query('SELECT count(*)::int AS n FROM commitment_icon')).rows[0].n;

describe('KALENDE_ICON_MAX_BYTES', () => {
  it('vaut 1 Mo (1 048 576 octets) sans réglage', () => {
    assert.equal(DEFAULT_ICON_MAX_BYTES, 1_048_576);
    for (const value of [undefined, '', '  ']) assert.equal(parseIconMaxBytes(value), DEFAULT_ICON_MAX_BYTES);
  });

  it('accepte un entier de 1 à 10 Mio et refuse le reste au démarrage', () => {
    assert.equal(parseIconMaxBytes('3145728'), 3_145_728);
    assert.equal(parseIconMaxBytes('10485760'), 10_485_760);
    for (const value of ['0', '-1', '1.5', '1e6', '1Mo', 'abc', '10485761']) {
      assert.throws(() => parseIconMaxBytes(value), /KALENDE_ICON_MAX_BYTES/, value);
    }
  });
});

describe('icône personnalisée d’un abonnement (#52)', () => {
  let app: App;
  let admin: Auth;
  let id: string;
  before(async () => {
    app = await testApp();
    admin = await setupAdmin(app);
    id = await createCommitment(app, admin);
  });
  after(() => app.close());

  it('sans icône : iconVersion null, lecture et retrait en 404', async () => {
    const commitment = (await app.inject({ url: `/api/v1/commitments/${id}`, headers: admin })).json();
    assert.equal(commitment.iconVersion, null);
    assert.equal((await get(app, admin, id)).statusCode, 404);
    assert.equal((await del(app, admin, id)).statusCode, 404);
  });

  for (const [type, data] of [
    ['image/png', PNG],
    ['image/jpeg', JPEG],
    ['image/webp', WEBP],
    ['image/avif', AVIF],
    ['image/avif', ftyp('avis')],
    ['image/avif', ftyp('mif1', 'miaf', 'avif')],
  ] as const) {
    it(`accepte ${type} (${data.subarray(0, 12).toString('hex')}) et rend les mêmes octets`, async () => {
      const sent = await put(app, admin, id, data, type);
      assert.equal(sent.statusCode, 200, sent.body);
      const version = createHash('sha256').update(data).digest('hex');
      assert.equal(sent.json().iconVersion, version);
      assert.equal(sent.json().id, id);
      const read = await get(app, admin, id);
      assert.equal(read.statusCode, 200);
      assert.deepEqual(read.rawPayload, data);
      assert.equal(read.headers['content-type'], type);
      assert.equal(read.headers.etag, `"${version}"`);
    });
  }

  it('en-têtes de lecture : nosniff, bac à sable, cache privé revalidé à chaque fois', async () => {
    await put(app, admin, id, PNG, 'image/png');
    const { headers } = await get(app, admin, id);
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['content-security-policy'], "default-src 'none'; sandbox");
    assert.equal(headers['cache-control'], 'private, no-cache');
  });

  it('If-None-Match égal : 304 sans corps ; après un remplacement : 200', async () => {
    await put(app, admin, id, PNG, 'image/png');
    const etag = (await get(app, admin, id)).headers.etag as string;
    for (const value of [etag, `W/${etag}`, `"autre", ${etag}`]) {
      const response = await get(app, admin, id, { 'if-none-match': value });
      assert.equal(response.statusCode, 304, value);
      assert.equal(response.body, '');
      assert.equal(response.headers.etag, etag);
    }
    await put(app, admin, id, JPEG, 'image/jpeg');
    assert.equal((await get(app, admin, id, { 'if-none-match': etag })).statusCode, 200);
    assert.equal(await stored(app), 1, 'remplacée, pas ajoutée');
  });

  it('la liste et le détail portent iconVersion', async () => {
    const version = (await put(app, admin, id, PNG, 'image/png')).json().iconVersion;
    const list = (await app.inject({ url: '/api/v1/commitments', headers: admin })).json();
    assert.equal(list.find((item: { id: string }) => item.id === id).iconVersion, version);
    const one = (await app.inject({ url: `/api/v1/commitments/${id}`, headers: admin })).json();
    assert.equal(one.iconVersion, version);
  });

  it('SVG refusé : 415 sous son vrai type, 422 déguisé ; rien n’est remplacé', async () => {
    await put(app, admin, id, PNG, 'image/png');
    const honest = await put(app, admin, id, SVG, 'image/svg+xml');
    assert.equal(honest.statusCode, 415);
    assert.equal(honest.json().code, 'unsupported_icon_type');
    const disguised = await put(app, admin, id, SVG, 'image/png');
    assert.equal(disguised.statusCode, 422);
    assert.equal(disguised.json().code, 'invalid_icon');
    assert.deepEqual((await get(app, admin, id)).rawPayload, PNG);
  });

  it('autres types déclarés, ou aucun : 415', async () => {
    for (const type of ['image/gif', 'image/heic', 'text/plain', 'application/json', 'application/octet-stream', undefined]) {
      const response = await put(app, admin, id, PNG, type);
      assert.equal(response.statusCode, 415, `${type} : ${response.body}`);
      assert.equal(response.json().code, 'unsupported_icon_type');
    }
  });

  it('contenu vide, tronqué, inconnu ou différent du type déclaré : 422', async () => {
    const cases: [string, Buffer, string][] = [
      ['vide', Buffer.alloc(0), 'image/png'],
      ['signature tronquée', PNG.subarray(0, 4), 'image/png'],
      ['texte', bytes('bonjour'), 'image/jpeg'],
      ['PNG annoncé JPEG', PNG, 'image/jpeg'],
      ['RIFF non WebP', bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt '), 'image/webp'],
      ['HEIC, même structure qu’AVIF', ftyp('heic', 'mif1', 'heic'), 'image/avif'],
      ['avif hors de la boîte ftyp', bytes([0, 0, 0, 16], 'ftypheic', [0, 0, 0, 0], 'avif'), 'image/avif'],
      ['boîte ftyp plus longue que le fichier', bytes([0, 0, 1, 0], 'ftypavif', [0, 0, 0, 0]), 'image/avif'],
    ];
    for (const [label, data, type] of cases) {
      const response = await put(app, admin, id, data, type);
      assert.equal(response.statusCode, 422, `${label} : ${response.body}`);
      assert.equal(response.json().code, 'invalid_icon', label);
    }
  });

  it('le type déclaré est lu sans tenir compte de la casse ni des paramètres', async () => {
    assert.equal((await put(app, admin, id, PNG, 'IMAGE/PNG; name=logo')).statusCode, 200);
    assert.equal((await get(app, admin, id)).headers['content-type'], 'image/png');
  });

  it('taille par défaut : 1 048 576 octets acceptés, 1 octet de plus refusé', async () => {
    const exact = Buffer.concat([PNG, Buffer.alloc(DEFAULT_ICON_MAX_BYTES - PNG.length)]);
    assert.equal((await put(app, admin, id, exact, 'image/png')).statusCode, 200);
    assert.equal((await get(app, admin, id)).rawPayload.length, DEFAULT_ICON_MAX_BYTES);
    const over = await put(app, admin, id, Buffer.concat([exact, Buffer.alloc(1)]), 'image/png');
    assert.equal(over.statusCode, 413);
    assert.equal(over.json().code, 'icon_too_large');
    assert.match(over.headers['content-type'] as string, /^application\/problem\+json/);
  });

  it('tout membre envoie et retire l’icône', async () => {
    const member = await createUser(app, 'membre', admin);
    assert.equal((await put(app, member, id, PNG, 'image/png')).statusCode, 200);
    const removed = await del(app, member, id);
    assert.equal(removed.statusCode, 200);
    assert.equal(removed.json().iconVersion, null);
    assert.equal((await get(app, member, id)).statusCode, 404);
  });

  it('sans jeton : 401 sur les trois routes', async () => {
    for (const response of [await put(app, {} as Auth, id, PNG, 'image/png'), await get(app, {} as Auth, id), await del(app, {} as Auth, id)]) {
      assert.equal(response.statusCode, 401);
    }
  });

  it('abonnement inconnu ou revenu : 404', async () => {
    const send = (url: string, payload: object) => app.inject({ method: 'POST', url: `/api/v1${url}`, headers: admin, payload });
    const incomeTypeId = (await send('/references/income-types', { name: 'Freelance' })).json().id;
    const income = (
      await send('/incomes', { name: 'Salaire', beneficiaryName: 'Lou', incomeTypeId, billing: { amountCents: 1, schedule: monthly } })
    ).json().id;
    assert.ok(income, 'revenu créé');
    for (const target of [UNKNOWN, income]) {
      assert.equal((await put(app, admin, target, PNG, 'image/png')).statusCode, 404);
      assert.equal((await get(app, admin, target)).statusCode, 404);
      assert.equal((await del(app, admin, target)).statusCode, 404);
    }
  });

  it('isolation : un autre foyer reçoit 404 sur les trois routes, sans rien changer', async () => {
    const version = (await put(app, admin, id, PNG, 'image/png')).json().iconVersion;
    const other = await setupAdmin(app, 'b@exemple.test', 'Foyer B');
    for (const response of [
      await put(app, other, id, JPEG, 'image/jpeg'),
      await get(app, other, id),
      await get(app, other, id, { 'if-none-match': `"${version}"` }),
      await del(app, other, id),
    ]) {
      assert.equal(response.statusCode, 404, response.body);
      assert.equal(response.json().code, 'not_found');
    }
    assert.deepEqual((await get(app, admin, id)).rawPayload, PNG);
  });

  it('la base refuse une icône rattachée à un autre foyer que son abonnement', async () => {
    const target = await createCommitment(app, admin, 'Autre');
    await assert.rejects(
      app.db.query(
        `INSERT INTO commitment_icon (entry_id, household_id, content_type, data, byte_size, sha256)
         SELECT $1, id, 'image/png', '\\x00', 1, 'x' FROM household WHERE name = 'Foyer B'`,
        [target],
      ),
      /commitment_icon_entry_fkey/,
    );
  });

  it('supprimer l’abonnement supprime son icône', async () => {
    const target = await createCommitment(app, admin, 'Éphémère');
    await put(app, admin, target, PNG, 'image/png');
    const count = await stored(app);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/commitments/${target}`, headers: admin })).statusCode, 204);
    assert.equal(await stored(app), count - 1);
  });

  it('les autres routes gardent la limite de corps par défaut', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/commitments',
      headers: { ...admin, 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'x'.repeat(1_100_000) }),
    });
    assert.equal(response.statusCode, 413);
    assert.equal(response.json().code, 'bad_request');
    // Une image envoyée à une route JSON reste refusée.
    const binary = await app.inject({ method: 'POST', url: '/api/v1/commitments', headers: { ...admin, 'content-type': 'image/png' }, payload: PNG });
    assert.equal(binary.statusCode, 415);
  });
});

describe('taille maximale réglée', () => {
  for (const max of [64, 2_000_000]) {
    it(`${max} octets : taille exacte acceptée, un de plus refusé, les autres routes inchangées`, async () => {
      const app = await testApp({ iconMaxBytes: max });
      try {
        const admin = await setupAdmin(app);
        const id = await createCommitment(app, admin);
        const exact = Buffer.concat([PNG, Buffer.alloc(max - PNG.length)]);
        assert.equal((await put(app, admin, id, exact, 'image/png')).statusCode, 200);
        const over = await put(app, admin, id, Buffer.concat([exact, Buffer.alloc(1)]), 'image/png');
        assert.equal(over.statusCode, 413);
        assert.equal(over.json().code, 'icon_too_large');
        const json = await app.inject({ method: 'PATCH', url: `/api/v1/commitments/${id}`, headers: admin, payload: { notes: 'n'.repeat(500) } });
        assert.equal(json.statusCode, 200, 'la limite d’icône ne s’applique pas au JSON');
      } finally {
        await app.close();
      }
    });
  }
});
