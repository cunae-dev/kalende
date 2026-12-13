import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barPercent, niceScale } from '../src/lib/chart.ts';

test('graduations rondes qui couvrent le maximum', () => {
  assert.deepEqual(niceScale(104794), { top: 150000, ticks: [0, 50000, 100000, 150000] });
  assert.deepEqual(niceScale(469199), { top: 600000, ticks: [0, 200000, 400000, 600000] });
  assert.deepEqual(niceScale(0), { top: 0, ticks: [0] });
  const { top, ticks } = niceScale(999);
  assert.ok(top >= 999 && ticks.length <= 5);
});

test('hauteur des barres bornée', () => {
  assert.equal(barPercent(50, 200), 25);
  assert.equal(barPercent(0, 200), 0);
  assert.equal(barPercent(-5, 200), 0);
  assert.equal(barPercent(300, 200), 100);
  assert.equal(barPercent(10, 0), 0);
});

test('empile dépenses et reste, ou dépenses et dépassement', async () => {
  const { monthStack } = await import('../src/lib/chart.ts');
  assert.deepEqual(monthStack(100_000, 450_000), { spent: 100_000, left: 350_000, over: 0, remainder: 350_000 });
  assert.deepEqual(monthStack(500_000, 450_000), { spent: 450_000, left: 0, over: 50_000, remainder: -50_000 });
  assert.deepEqual(monthStack(0, 0), { spent: 0, left: 0, over: 0, remainder: 0 });
});
