import assert from 'node:assert/strict';
import { test } from 'node:test';
import { categoryTone, shownAmount, sortByName, splitEnded, TONES } from '../src/lib/entry-list.ts';

/** @param {{ name: string }[]} list */
const names = (list) => list.map(({ name }) => name);

test('trie selon le français : les accents ne rejettent plus un nom en fin de liste', () => {
  const list = [{ name: 'Streaming vidéo' }, { name: 'Électricité' }, { name: 'assurance' }, { name: 'Box internet' }];
  assert.deepEqual(names(sortByName(list, 'fr')), ['assurance', 'Box internet', 'Électricité', 'Streaming vidéo']);
  assert.deepEqual(names(sortByName([{ name: 'Forfait 10' }, { name: 'Forfait 9' }], 'fr')), ['Forfait 9', 'Forfait 10']);
});

test('range les abonnements terminés à part, chaque groupe trié', () => {
  /** @type {{ name: string, status: 'active' | 'ended' }[]} */
  const list = [
    { name: 'Loyer', status: 'active' }, { name: 'Journal numérique', status: 'ended' },
    { name: 'Électricité', status: 'active' }, { name: 'Ancien forfait', status: 'ended' },
  ];
  const { current, ended } = splitEnded(list, 'fr');
  assert.deepEqual(names(current), ['Électricité', 'Loyer']);
  assert.deepEqual(names(ended), ['Ancien forfait', 'Journal numérique']);
});

test('affiche le dernier prix connu quand aucune échéance ne vient', () => {
  const revisions = [
    { effectiveFrom: '2026-03-01', amountCents: 999 },
    { effectiveFrom: '2025-01-01', amountCents: 799 },
  ];
  assert.equal(shownAmount({ nextOccurrence: null, revisions }), 999);
  assert.equal(shownAmount({ nextOccurrence: { amountCents: 1299 }, revisions }), 1299);
  assert.equal(shownAmount({ nextOccurrence: null, revisions: [] }), null);
});

test('donne une teinte stable par catégorie', () => {
  const id = '0b8f6c1e-2f4c-4b8e-9f00-3a1b2c3d4e5f';
  assert.equal(categoryTone(id), categoryTone(id));
  const tone = categoryTone(id) ?? -1;
  assert.ok(tone >= 0 && tone < TONES);
  assert.equal(categoryTone(null), null);
});
