import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialServerChoice, resolveServerChoice } from '../src/server-choice.ts';
import { defaultServer } from '../src/shared.ts';

test('initialServerChoice sélectionne app.kalende.fr par défaut et préremplit un serveur perso valide', () => {
  assert.deepEqual(initialServerChoice(''), { selfHosted: false, customAddress: '' });
  assert.deepEqual(initialServerChoice(defaultServer), { selfHosted: false, customAddress: '' });
  assert.deepEqual(initialServerChoice('app.kalende.fr'), { selfHosted: false, customAddress: '' });
  assert.deepEqual(initialServerChoice('http://invalide'), { selfHosted: false, customAddress: '' });

  assert.deepEqual(initialServerChoice('https://kalende.maison.lan'), {
    selfHosted: true,
    customAddress: 'https://kalende.maison.lan',
  });
  assert.deepEqual(initialServerChoice('kalende.maison.lan/api'), {
    selfHosted: true,
    customAddress: 'https://kalende.maison.lan',
  });
});

test('resolveServerChoice retourne app.kalende.fr sans case cochée ou normalise l’adresse auto-hébergée', () => {
  assert.equal(resolveServerChoice(false, 'n-importe-quoi'), defaultServer);
  assert.equal(resolveServerChoice(true, 'kalende.maison.lan'), 'https://kalende.maison.lan');
  assert.equal(resolveServerChoice(true, 'http://kalende.maison.lan'), null);
  assert.equal(resolveServerChoice(true, ''), null);
});
