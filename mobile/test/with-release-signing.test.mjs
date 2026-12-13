import assert from 'node:assert/strict';
import { test } from 'node:test';
import withReleaseSigning, {
  applyReleaseSigning,
  RELEASE_SIGNING_MARKER,
} from '../plugins/with-release-signing.mjs';

const sampleGradle = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            signingConfig signingConfigs.debug
            minifyEnabled true
        }
    }
}`;

test('applyReleaseSigning ajoute la signature release par variables d’environnement et garde debug intact', () => {
  const once = applyReleaseSigning(sampleGradle);
  assert.match(once, new RegExp(RELEASE_SIGNING_MARKER));
  assert.match(once, /KALENDE_UPLOAD_STORE_FILE/);
  assert.match(once, /KALENDE_UPLOAD_STORE_PASSWORD/);
  assert.match(once, /KALENDE_UPLOAD_KEY_ALIAS/);
  assert.match(once, /KALENDE_UPLOAD_KEY_PASSWORD/);
  assert.match(
    once,
    /debug\s*\{\s*signingConfig signingConfigs\.debug\s*\}/,
  );
  assert.match(
    once,
    /release\s*\{\s*signingConfig System\.getenv\('KALENDE_UPLOAD_STORE_FILE'\) \? signingConfigs\.release : signingConfigs\.debug/,
  );

  // Idempotent au second passage.
  assert.equal(applyReleaseSigning(once), once);
});

test('applyReleaseSigning échoue explicitement si la structure attendue manque', () => {
  assert.throws(() => applyReleaseSigning('android {}'), /signingConfigs\.debug/);
  assert.throws(
    () => applyReleaseSigning('android { signingConfigs { debug {\n } } }'),
    /buildTypes\.release/,
  );
});

test('withReleaseSigning enregistre le mod appBuildGradle et rejette un langage autre que groovy', async () => {
  const configured = withReleaseSigning({ name: 'Kalende', slug: 'kalende' });
  assert.equal(typeof configured.mods?.android?.appBuildGradle, 'function');

  const res = await configured.mods.android.appBuildGradle({
    modResults: { language: 'groovy', contents: sampleGradle },
  });
  assert.match(res.modResults.contents, new RegExp(RELEASE_SIGNING_MARKER));

  await assert.rejects(
    () => configured.mods.android.appBuildGradle({
      modResults: { language: 'kts', contents: '' },
    }),
    /build\.gradle non pris en charge.*kts/,
  );
});
