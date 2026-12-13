import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserStorage } from '../src/lib/storage.ts';

/**
 * Remplace un stockage global le temps d'un essai, puis remet celui de Node.
 * @param {'localStorage' | 'sessionStorage'} name
 * @param {PropertyDescriptor} descriptor
 * @param {() => void} run
 */
function withGlobal(name, descriptor, run) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, ...descriptor });
  try {
    run();
  } finally {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
}

test('stockage absent (tests, app React Native) : null', () => {
  withGlobal('localStorage', { value: undefined }, () => assert.equal(browserStorage('local'), null));
  withGlobal('sessionStorage', { value: undefined }, () => assert.equal(browserStorage('session'), null));
});

test('stockage présent : celui demandé, local par défaut', () => {
  const local = { name: 'local' };
  const session = { name: 'session' };
  withGlobal('localStorage', { value: local }, () => {
    withGlobal('sessionStorage', { value: session }, () => {
      assert.equal(browserStorage(), local);
      assert.equal(browserStorage('session'), session);
    });
  });
});

test('stockage bloqué par le navigateur (SecurityError) : null', () => {
  withGlobal('localStorage', { get() { throw new Error('SecurityError'); } }, () => {
    assert.equal(browserStorage('local'), null);
  });
});
