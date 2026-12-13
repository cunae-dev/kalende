import assert from 'node:assert/strict';
import { test } from 'node:test';
import { malformedHash, returnHome, sectionFromHash, settingsTabFromHash } from '../src/lib/navigation.ts';

test('lit la section dans l’adresse et revient à l’accueil sinon', () => {
  assert.equal(sectionFromHash('#revenus'), 'revenus');
  assert.equal(sectionFromHash('#/calendrier'), 'calendrier');
  assert.equal(sectionFromHash('#Parametres'), 'parametres');
  assert.equal(sectionFromHash(''), 'accueil');
  assert.equal(sectionFromHash('#inconnu'), 'accueil');
});

test('l’ancienne section Comptes mène aux Paramètres', () => {
  assert.equal(sectionFromHash('#comptes'), 'parametres');
});

test('fin de session : l’adresse suit la section, un clic peut rouvrir celle quittée', () => {
  /** @type {[string, string[]][]} */
  const cases = [['#parametres', ['#accueil']], ['#calendrier', ['#accueil']], ['#accueil', []], ['', []]];
  for (const [hash, replaced] of cases) {
    /** @type {string[]} */
    const calls = [];
    const address = { hash, replace(/** @type {string} */ url) { calls.push(url); address.hash = url; } };
    const section = returnHome(address);
    assert.equal(section, 'accueil');
    assert.equal(sectionFromHash(address.hash), section);
    assert.deepEqual(calls, replaced);
  }
});

test('un onglet des Paramètres garde la section Paramètres', () => {
  assert.equal(sectionFromHash('#parametres/foyer'), 'parametres');
  assert.equal(sectionFromHash('#/parametres/donnees'), 'parametres');
});

test('onglet des Paramètres lu dans l’adresse, premier onglet sinon', () => {
  assert.equal(settingsTabFromHash('#parametres/compte'), 'compte');
  assert.equal(settingsTabFromHash('#Parametres/Notifications'), 'notifications');
  assert.equal(settingsTabFromHash('#parametres/administration'), 'administration');
  assert.equal(settingsTabFromHash('#parametres'), 'apparence');
  assert.equal(settingsTabFromHash('#parametres/inconnu'), 'apparence');
  assert.equal(settingsTabFromHash('#accueil'), 'apparence');
});

test('anciennes adresses /foyer et /donnees : onglet Administration', () => {
  assert.equal(settingsTabFromHash('#parametres/foyer'), 'administration');
  assert.equal(settingsTabFromHash('#parametres/donnees'), 'administration');
});

test('onglet absent de la liste : retour au premier onglet', () => {
  const tabs = /** @type {const} */ (['apparence', 'compte']);
  assert.equal(settingsTabFromHash('#parametres/administration', tabs), 'apparence');
  assert.equal(settingsTabFromHash('#parametres/compte', tabs), 'compte');
});

test('une adresse mal encodée mène à l’accueil sans planter l’app (#137, constat 3)', () => {
  assert.equal(sectionFromHash('#%'), 'accueil');
  assert.equal(sectionFromHash('#revenus%E0'), 'accueil');
  assert.equal(settingsTabFromHash('#parametres/%E0'), 'apparence');
  assert.equal(settingsTabFromHash('#parametres/compte%'), 'apparence');
  // Le décodage normal est gardé.
  assert.equal(sectionFromHash('#%62ilan'), 'bilan');
});

test('fragment mal encodé repéré avant le démarrage du routeur (#138)', () => {
  assert.equal(malformedHash('#%'), true);
  assert.equal(malformedHash('#parametres/%E0'), true);
  assert.equal(malformedHash('#revenus'), false);
  assert.equal(malformedHash('#parametres/compte'), false);
  assert.equal(malformedHash('#%C3%A9'), false);
  assert.equal(malformedHash(''), false);
});
