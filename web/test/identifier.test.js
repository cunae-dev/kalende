import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminEmailNote, identifierKind, usernamePattern } from '../src/lib/identifier.ts';

test('le champ de connexion suit le mode du serveur et l’envoi de mails (#60)', () => {
  assert.equal(identifierKind('multi', false).label, 'Adresse mail');
  assert.equal(identifierKind('multi', true).type, 'email');
  assert.equal(identifierKind('standalone', false).label, 'Pseudo');
  assert.equal(identifierKind('standalone', false).type, 'text');
  assert.equal(identifierKind('standalone', true).label, 'Pseudo ou adresse mail');
  assert.equal(identifierKind('standalone', true).wrong, 'Identifiant ou mot de passe incorrect.');
});

test('le motif du pseudo reprend la règle de l’API', () => {
  const valid = new RegExp(`^(?:${usernamePattern})$`, 'v');
  for (const ok of ['alex', 'a.b_c-d', 'ABC', 'x'.repeat(50)]) assert.ok(valid.test(ok), ok);
  for (const ko of ['ab', 'élise', 'a b', 'a@b', 'x'.repeat(51)]) assert.ok(!valid.test(ko), ko);
});

test('adresse saisie par l’admin chez soi : texte selon l’envoi de mails (#72)', () => {
  assert.equal(adminEmailNote(true), 'Un lien de confirmation y sera envoyé. Cliquez-le dans les 30 minutes pour vous connecter avec cette adresse et recevoir un mot de passe oublié.');
  assert.equal(adminEmailNote(false), 'Les mails ne sont pas réglés : l’adresse est gardée sans confirmation et ne sert pas encore à vous connecter.');
});
