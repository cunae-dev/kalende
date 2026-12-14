import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTourDone, saveTourDone, spotlight, tourSteps } from '../src/lib/tour.ts';
import fr from '../src/lib/i18n/messages/fr.json' with { type: 'json' };
import en from '../src/lib/i18n/messages/en.json' with { type: 'json' };

test('deux étapes : abonnements sur l’accueil, puis revenus', () => {
  assert.deepEqual(tourSteps.map(({ id, section }) => [id, section]), [['commitments', 'accueil'], ['incomes', 'revenus']]);
  for (const step of tourSteps) {
    assert.ok(fr[step.title] && fr[step.text] && en[step.title] && en[step.text], step.id);
  }
});

test('zone éclairée : la cible avec une marge, coupée à l’écran et au-dessus de la fiche', () => {
  const view = { width: 375, height: 800 };
  assert.deepEqual(spotlight({ top: 100, left: 16, width: 343, height: 200 }, view), { top: 92, left: 8, width: 359, height: 216 });
  // Cible plus haute que l'écran : on garde la partie visible, au-dessus d'une fiche de 250 px.
  assert.deepEqual(spotlight({ top: 50, left: 16, width: 343, height: 2000 }, view, 250), { top: 42, left: 8, width: 359, height: 500 });
  // Cible hors de l'écran : rien à éclairer.
  assert.equal(spotlight({ top: 900, left: 0, width: 100, height: 100 }, view), null);
});

test('visite vue une fois par compte', () => {
  /** @type {Map<string, string>} */
  const data = new Map();
  const storage = { getItem: (/** @type {string} */ k) => data.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => data.set(k, v) };
  assert.equal(readTourDone('a', storage), false);
  saveTourDone('a', storage);
  assert.equal(readTourDone('a', storage), true);
  assert.equal(readTourDone('b', storage), false);
  assert.equal(readTourDone('a', null), false);
});
