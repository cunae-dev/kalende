import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menuKey, openerKey } from '../src/lib/row-menu.ts';

test('flèches : parcours en boucle des choix du menu', () => {
  assert.deepEqual(menuKey('ArrowDown', 0, 4), { focus: 1 });
  assert.deepEqual(menuKey('ArrowDown', 3, 4), { focus: 0 });
  assert.deepEqual(menuKey('ArrowUp', 0, 4), { focus: 3 });
  assert.deepEqual(menuKey('ArrowUp', 2, 4), { focus: 1 });
});

test('Début et Fin vont au premier et au dernier choix', () => {
  assert.deepEqual(menuKey('Home', 2, 4), { focus: 0 });
  assert.deepEqual(menuKey('End', 0, 4), { focus: 3 });
});

test('Échap ferme et rend le focus au bouton ; Tab ferme sans le reprendre', () => {
  assert.deepEqual(menuKey('Escape', 1, 4), { close: 'restore' });
  assert.deepEqual(menuKey('Tab', 1, 4), { close: 'leave' });
  assert.deepEqual(menuKey('Escape', -1, 0), { close: 'restore' });
});

test('focus hors liste : flèche bas au premier choix, flèche haut au dernier', () => {
  assert.deepEqual(menuKey('ArrowDown', -1, 3), { focus: 0 });
  assert.deepEqual(menuKey('ArrowUp', -1, 3), { focus: 2 });
});

test('autres touches sans effet : Entrée et Espace restent aux boutons', () => {
  assert.equal(menuKey('Enter', 0, 4), null);
  assert.equal(menuKey(' ', 0, 4), null);
  assert.equal(menuKey('a', 0, 4), null);
});

test('bouton fermé : flèche bas ouvre sur le premier choix, flèche haut sur le dernier', () => {
  assert.equal(openerKey('ArrowDown', 4), 0);
  assert.equal(openerKey('ArrowUp', 4), 3);
  assert.equal(openerKey('Enter', 4), null);
  assert.equal(openerKey('ArrowDown', 0), null);
});
