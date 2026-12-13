import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDate, localTodayIso, weekdayHeaders } from '../src/date-utils.ts';
import { setLocale } from '../src/shared.ts';

test('weekdayHeaders suit les changements de langue FR ↔ EN sans rester figé à l’import', () => {
  try {
    setLocale('fr', null);
    assert.deepEqual(weekdayHeaders(), ['L', 'M', 'M', 'J', 'V', 'S', 'D']);

    setLocale('en', null);
    assert.deepEqual(weekdayHeaders(), ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  } finally {
    setLocale('fr', null);
  }
});

test('isDate accepte les dates ISO valides et rejette les dates impossibles', () => {
  assert.equal(isDate('2024-02-29'), true);
  assert.equal(isDate('2026-12-01'), true);
  assert.equal(isDate('2023-02-29'), false);
  assert.equal(isDate('2024-13-01'), false);
  assert.equal(isDate('24-01-01'), false);
  assert.equal(isDate(''), false);
});

test('localTodayIso formate la date locale de l’appareil sans décalage UTC', () => {
  assert.equal(localTodayIso(new Date(2026, 5, 1, 0, 30, 0)), '2026-06-01');
  assert.equal(localTodayIso(new Date(2026, 11, 31, 23, 59, 0)), '2026-12-31');
});
