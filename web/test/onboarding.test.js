import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  alreadyAdded, mayOnboard, needsOnboarding, prefersReducedMotion, readSkipped, remainingSuggestions, saveSkipped, stepNumber,
} from '../src/lib/onboarding.ts';

/** @param {Record<string, string>} initial */
function memoryStorage(initial = {}) {
  /** @type {Map<string, string>} */
  const data = new Map(Object.entries(initial));
  return {
    /** @param {string} key */
    getItem: (key) => data.get(key) ?? null,
    /** @param {string} key @param {string} value */
    setItem: (key, value) => data.set(key, value),
    data,
  };
}

const fresh = { admin: true, demo: false, commitments: 0, paymentMethods: 0, skipped: false };

test('accueil montré à l’admin d’un foyer sans moyen de paiement ni abonnement', () => {
  assert.equal(needsOnboarding(fresh), true);
});

test('pas d’accueil pour un membre, la démo, un foyer déjà rempli ou un accueil passé', () => {
  assert.equal(needsOnboarding({ ...fresh, admin: false }), false);
  assert.equal(needsOnboarding({ ...fresh, demo: true }), false);
  assert.equal(needsOnboarding({ ...fresh, commitments: 1 }), false);
  assert.equal(needsOnboarding({ ...fresh, paymentMethods: 2 }), false);
  assert.equal(needsOnboarding({ ...fresh, skipped: true }), false);
});

test('liste illisible : pas d’accueil dans le doute', () => {
  assert.equal(needsOnboarding({ ...fresh, paymentMethods: null }), false);
});

test('la liste n’est lue que si l’accueil reste possible', () => {
  assert.equal(mayOnboard(fresh), true);
  assert.equal(mayOnboard({ ...fresh, commitments: 3 }), false);
});

test('suggestions déjà ajoutées retirées, sans tenir compte des accents ni de la casse', () => {
  const suggestions = [{ label: 'Carte perso' }, { label: 'Prélèvement' }, { label: 'PayPal' }];
  const added = [{ name: 'carte PERSO' }, { name: 'Prelevement' }];
  assert.deepEqual(remainingSuggestions(suggestions, added), [{ label: 'PayPal' }]);
  assert.equal(alreadyAdded(' paypal ', [{ name: 'PayPal' }]), true);
  assert.equal(alreadyAdded('BNP Perso', [{ name: 'PayPal' }]), false);
});

test('numéro d’étape à partir de 1', () => {
  assert.equal(stepNumber('welcome'), 1);
  assert.equal(stepNumber('methods'), 2);
  assert.equal(stepNumber('done'), 3);
});

test('accueil passé retenu par compte, dans ce navigateur', () => {
  const storage = memoryStorage();
  assert.equal(readSkipped('compte-1', storage), false);
  saveSkipped('compte-1', storage);
  assert.equal(readSkipped('compte-1', storage), true);
  assert.equal(readSkipped('compte-2', storage), false);
});

test('stockage indisponible : ni erreur ni accueil considéré comme passé', () => {
  const broken = { getItem: () => { throw new Error('bloqué'); }, setItem: () => { throw new Error('bloqué'); } };
  assert.equal(readSkipped('compte-1', broken), false);
  assert.doesNotThrow(() => saveSkipped('compte-1', broken));
  assert.equal(readSkipped('compte-1', null), false);
});

test('mouvement réduit suivi depuis la préférence du système', () => {
  assert.equal(prefersReducedMotion(() => ({ matches: true })), true);
  assert.equal(prefersReducedMotion(() => ({ matches: false })), false);
  assert.equal(prefersReducedMotion(undefined), false);
});
