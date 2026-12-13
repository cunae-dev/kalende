import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docUrl, webhookDocUrl } from '../src/help-url.ts';

test('docUrl pointe vers la documentation dans la langue demandée', () => {
  assert.equal(docUrl('fr'), 'https://doc.kalende.fr/');
  assert.equal(docUrl('en'), 'https://doc.kalende.fr/en/');
});

test('webhookDocUrl pointe vers la section webhook dans la langue demandée', () => {
  assert.equal(webhookDocUrl('fr'), 'https://doc.kalende.fr/api#webhook');
  assert.equal(webhookDocUrl('en'), 'https://doc.kalende.fr/en/api#webhook');
});
