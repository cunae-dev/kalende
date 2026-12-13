import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractCode, takeToken, setNotice, takeNotice } from '../src/lib/verification.ts';

test('garde les 6 chiffres d’un code collé, avec ou sans texte autour', () => {
  assert.equal(extractCode('482913'), '482913');
  assert.equal(extractCode(' 482 913 '), '482913');
  assert.equal(extractCode('Ton code Kalende : 482913'), '482913');
  assert.equal(extractCode('4829135'), '482913');
  assert.equal(extractCode('abc'), '');
});

test('lit le jeton du lien et le retire de l’adresse', () => {
  /** @type {string[]} */
  const replaced = [];
  const history = {
    /** @type {(data: unknown, unused: string, url: string) => void} */
    replaceState: (_data, _unused, url) => { replaced.push(url); },
  };
  assert.equal(takeToken({ href: 'https://app.kalende.fr/valider?token=abc_123' }, history), 'abc_123');
  assert.deepEqual(replaced, ['/valider']);
  assert.equal(takeToken({ href: 'https://app.kalende.fr/reinitialiser?x=1&token=t#h' }, history), 't');
  assert.equal(replaced[1], '/reinitialiser?x=1#h');
  assert.equal(takeToken({ href: 'https://app.kalende.fr/valider' }, history), '');
  assert.equal(replaced.length, 2);
});

/** @param {Record<string, string>} [initial] */
function memorySession(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    /** @param {string} k */ getItem: (k) => data.get(k) ?? null,
    /** @param {string} k @param {string} v */ setItem: (k, v) => { data.set(k, v); },
    /** @param {string} k */ removeItem: (k) => { data.delete(k); },
    data,
  };
}

test('message de connexion : affiché une seule fois', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const store = memorySession();
  Object.defineProperty(globalThis, 'sessionStorage', { value: store, configurable: true });
  try {
    setNotice('Compte supprimé.');
    assert.equal(takeNotice(), 'Compte supprimé.');
    assert.equal(takeNotice(), '');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});

test('sans stockage de session : aucun plantage, aucun message', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const broken = { getItem: () => { throw new Error('bloqué'); }, setItem: () => { throw new Error('bloqué'); }, removeItem: () => {} };
  Object.defineProperty(globalThis, 'sessionStorage', { value: broken, configurable: true });
  try {
    assert.doesNotThrow(() => setNotice('x'));
    assert.equal(takeNotice(), '');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});
