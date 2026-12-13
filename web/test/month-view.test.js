import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monthView, shiftMonth } from '../src/lib/month-view.ts';

test('calcule les bornes inclusives et les semaines du mois civil', () => {
  const february = monthView('2028-02');
  assert.equal(february.from, '2028-02-01');
  assert.equal(february.to, '2028-02-29');
  assert.equal(february.days.length, 29);
  assert.deepEqual(february.weeks[0].slice(0, 3), [null, '2028-02-01', '2028-02-02']);
  assert.ok(february.weeks.every((week) => week.length === 7));
  assert.equal(monthView('2027-02').to, '2027-02-28');
});

test('navigue entre décembre et janvier dans les deux sens', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
});

test('ouvre le détail du calendrier sur la prochaine échéance, sinon sur aujourd’hui', async () => {
  const { nextDueDay } = await import('../src/lib/month-view.ts');
  assert.equal(nextDueDay(['2026-12-01', '2026-12-15', '2026-12-10', '2026-12-10'], '2026-12-09'), '2026-12-10');
  assert.equal(nextDueDay(['2026-12-09'], '2026-12-09'), '2026-12-09');
  assert.equal(nextDueDay(['2026-12-01'], '2026-12-09'), '2026-12-09');
  assert.equal(nextDueDay([], '2026-12-09'), '2026-12-09');
});
