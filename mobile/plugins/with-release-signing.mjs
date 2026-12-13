// Plugin Expo local : prépare la signature Android release (APK et AAB) via variables
// d'environnement externes, sans jamais committer de keystore ni de mot de passe dans le dépôt.
import { withAppBuildGradle } from 'expo/config-plugins';

export const RELEASE_SIGNING_MARKER = '// kalende-release-signing';

const RELEASE_SIGNING_BLOCK = `
        ${RELEASE_SIGNING_MARKER}
        if (System.getenv('KALENDE_UPLOAD_STORE_FILE')) {
            def storePath = System.getenv('KALENDE_UPLOAD_STORE_FILE')
            def storePasswordValue = System.getenv('KALENDE_UPLOAD_STORE_PASSWORD')
            def keyAliasValue = System.getenv('KALENDE_UPLOAD_KEY_ALIAS')
            def keyPasswordValue = System.getenv('KALENDE_UPLOAD_KEY_PASSWORD')
            if (!storePasswordValue || !keyAliasValue || !keyPasswordValue) {
                throw new GradleException('Variables KALENDE_UPLOAD_STORE_PASSWORD, KALENDE_UPLOAD_KEY_ALIAS et KALENDE_UPLOAD_KEY_PASSWORD requises avec KALENDE_UPLOAD_STORE_FILE.')
            }
            def storeFileObj = file(storePath)
            if (!storeFileObj.exists()) {
                throw new GradleException("Keystore Android introuvable : \${storePath}")
            }
            release {
                storeFile storeFileObj
                storePassword storePasswordValue
                keyAlias keyAliasValue
                keyPassword keyPasswordValue
            }
        }`;

export function applyReleaseSigning(contents) {
  if (contents.includes(RELEASE_SIGNING_MARKER)) return contents;

  const debugBlockRe = /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\n\s*\})/;
  if (!debugBlockRe.test(contents)) {
    throw new Error('Bloc signingConfigs.debug introuvable dans android/app/build.gradle');
  }
  const withConfig = contents.replace(debugBlockRe, `$1${RELEASE_SIGNING_BLOCK}`);

  const releaseSigningRe = /(buildTypes\s*\{[\s\S]*?\brelease\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
  if (!releaseSigningRe.test(withConfig)) {
    throw new Error('signingConfig signingConfigs.debug introuvable dans buildTypes.release');
  }
  return withConfig.replace(
    releaseSigningRe,
    "$1signingConfig System.getenv('KALENDE_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
  );
}

export default function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error(`Langage build.gradle non pris en charge : ${mod.modResults.language}`);
    }
    mod.modResults.contents = applyReleaseSigning(mod.modResults.contents);
    return mod;
  });
}
