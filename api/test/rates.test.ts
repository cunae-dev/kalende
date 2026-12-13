// Taux de change (#82) : lecture de Frankfurter v2, conversion en entiers, mise à jour.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { convertCents, fetchRates, loadRates, parseRates, parseRatesUrl, refreshRates, saveRates, DEFAULT_RATES_URL, type Rates } from '../src/rates.ts';
import { freshDb } from './helpers.ts';
import type { Db } from '../src/db.ts';

const sample = [
  { date: '2026-11-29', base: 'EUR', quote: 'USD', rate: 1.0957 },
  { date: '2026-11-28', base: 'EUR', quote: 'USD', rate: 1.09 },
  { date: '2026-11-29', base: 'EUR', quote: 'GBP', rate: 0.83504 },
  { date: '2026-11-29', base: 'EUR', quote: 'JPY', rate: 174.81 },
  { date: '2026-11-28', base: 'EUR', quote: 'ADA', rate: 7.5349 },
  { date: '2026-11-29', base: 'USD', quote: 'CHF', rate: 0.8 },
  { date: 'hier', base: 'EUR', quote: 'CHF', rate: 0.9 },
  { date: '2026-02-29', base: 'EUR', quote: 'CHF', rate: 0.9 },
  { date: '2026-12-32', base: 'EUR', quote: 'USD', rate: 1.2 },
  { date: '2026-11-29', base: 'EUR', quote: 'SEK', rate: -1 },
];

describe('taux de change : lecture et conversion', () => {
  it('KALENDE_RATES_URL : défaut, off, adresse ; le reste est refusé', () => {
    assert.equal(parseRatesUrl(undefined), DEFAULT_RATES_URL);
    assert.equal(parseRatesUrl(' off '), null);
    assert.equal(parseRatesUrl('http://frankfurter:8080/v2/rates?base=EUR'), 'http://frankfurter:8080/v2/rates?base=EUR');
    for (const bad of ['ftp://x', 'pas une adresse', 'https://a:b@x.test/']) assert.throws(() => parseRatesUrl(bad), /KALENDE_RATES_URL/);
  });

  it('v2 : seulement base EUR, devises à 2 décimales, date et taux valides ; la plus récente gagne', () => {
    assert.deepEqual(parseRates(sample).sort((a, b) => a.quote.localeCompare(b.quote)), [
      { quote: 'GBP', rateE8: 83_504_000, rateDate: '2026-11-29' },
      { quote: 'USD', rateE8: 109_570_000, rateDate: '2026-11-29' },
    ]);
    assert.throws(() => parseRates({ rates: {} }), /liste attendue/);
  });

  it('conversion entière, arrondie au centime', () => {
    const rates: Rates = new Map([
      ['EUR', { rateE8: 100_000_000, rateDate: null }],
      ['USD', { rateE8: 109_570_000, rateDate: '2026-11-29' }],
      ['GBP', { rateE8: 83_504_000, rateDate: '2026-11-29' }],
    ]);
    assert.equal(convertCents(1000, 'EUR', 'EUR', rates), 1000);
    assert.equal(convertCents(1000, 'USD', 'EUR', rates), 913); // 10 $ ≈ 9,1266 €
    assert.equal(convertCents(1000, 'EUR', 'USD', rates), 1096); // 10 € = 10,957 $
    assert.equal(convertCents(1000, 'USD', 'GBP', rates), 762); // croisé par l'euro
    assert.equal(convertCents(1_000_000_000_000, 'GBP', 'USD', rates), 1_312_152_711_247);
    assert.equal(convertCents(1000, 'CHF', 'EUR', rates), null);
  });

  it('téléchargement : sans redirection, délai borné, erreur HTTP et taille refusées', async () => {
    let options: RequestInit | undefined;
    const ok = (async (_url: string, init?: RequestInit) => {
      options = init;
      return new Response(JSON.stringify(sample), { status: 200 });
    }) as typeof fetch;
    assert.equal((await fetchRates('https://taux.test/', ok)).length, 2);
    assert.equal(options?.redirect, 'error');
    assert.ok(options?.signal instanceof AbortSignal);
    const failed = (async () => new Response('', { status: 503 })) as typeof fetch;
    await assert.rejects(fetchRates('https://taux.test/', failed), /HTTP 503/);
    const huge = (async () => new Response('[]', { status: 200, headers: { 'content-length': String(10 * 1024 * 1024) } })) as typeof fetch;
    await assert.rejects(fetchRates('https://taux.test/', huge), /trop grande/);
  });

  it('refuse une réponse au-delà de 2 Mio d’octets, même sans Content-Length', async () => {
    const body = JSON.stringify([{ ...sample[0], note: 'é'.repeat(1_100_000) }]);
    const fetcher = (async () => new Response(body)) as typeof fetch;
    await assert.rejects(fetchRates('https://taux.test/', fetcher), /trop grande/);
  });
});

describe('taux de change : en base', () => {
  let db: Db;
  before(async () => {
    db = await freshDb();
  });
  after(() => db.end());

  it('enregistrés, puis un taux plus ancien ne remplace pas le plus récent', async () => {
    await saveRates(db, [{ quote: 'USD', rateE8: 110_000_000, rateDate: '2026-11-29' }]);
    await saveRates(db, [{ quote: 'USD', rateE8: 120_000_000, rateDate: '2026-11-01' }]);
    const rates = await loadRates(db);
    assert.deepEqual(rates.get('USD'), { rateE8: 110_000_000, rateDate: '2026-11-29' });
    assert.deepEqual(rates.get('EUR'), { rateE8: 100_000_000, rateDate: null });
  });

  it('mise à jour en échec : journal sans détail, serveur intact', async () => {
    const warnings: object[] = [];
    const log = { info: () => {}, warn: (o: object) => warnings.push(o) };
    await refreshRates(db, 'https://taux.test/', log, (async () => { throw new Error('réseau coupé'); }) as typeof fetch);
    assert.deepEqual(warnings, [{ reason: 'réseau coupé' }]);
    assert.equal((await loadRates(db)).get('USD')?.rateE8, 110_000_000);
  });
});
