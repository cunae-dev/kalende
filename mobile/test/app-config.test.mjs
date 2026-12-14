import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';

const appJson = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
const pkgJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('app.json et package.json partagent la même version 1.1.0 et versionCode/buildNumber 26', () => {
  assert.equal(appJson.expo.version, '1.1.0');
  assert.equal(pkgJson.version, appJson.expo.version);
  assert.equal(appJson.expo.android.versionCode, 26);
  assert.equal(appJson.expo.ios.buildNumber, '26');
});

test('identifiant définitif fr.kalende.app, le même sur Android et iOS', () => {
  assert.equal(appJson.expo.android.package, 'fr.kalende.app');
  assert.equal(appJson.expo.ios.bundleIdentifier, appJson.expo.android.package);
});

test('blockedPermissions bloque biométrie, FCM et badges tiers sans bloquer WAKE_LOCK ni RECEIVE_BOOT_COMPLETED', () => {
  const blocked = new Set(appJson.expo.android.blockedPermissions);
  for (const perm of [
    'android.permission.USE_BIOMETRIC',
    'android.permission.USE_FINGERPRINT',
    'com.google.android.c2dm.permission.RECEIVE',
    'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
    'com.sec.android.provider.badge.permission.READ',
    'me.everything.badger.permission.BADGE_COUNT_WRITE',
  ]) {
    assert.equal(blocked.has(perm), true, `permission attendue dans blockedPermissions : ${perm}`);
  }
  assert.equal(blocked.has('android.permission.WAKE_LOCK'), false);
  assert.equal(blocked.has('android.permission.RECEIVE_BOOT_COMPLETED'), false);
});
