// Plugin Expo local : écran de démarrage natif Android réduit au fond uni de l'app, clair ou sombre
// selon le thème du téléphone. Le mot « Kalende » apparaît ensuite en fondu sur le même fond
// (src/Opening.tsx) : pas de flash blanc, pas de logo qui saute entre l'écran natif et l'app.
import { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } from 'expo/config-plugins';

/** Mêmes valeurs que palette().bg dans src/theme.tsx. */
export const LAUNCH_BACKGROUND = { light: '#f5f6f8', dark: '#17181b' };
export const LAUNCH_COLOR_NAME = 'splashscreen_background';

const background = `@color/${LAUNCH_COLOR_NAME}`;

export function applyLaunchColor(colors, value) {
  return AndroidConfig.Colors.assignColorValue(colors, { name: LAUNCH_COLOR_NAME, value });
}

function setItem(style, name, value, targetApi) {
  style.item = (style.item ?? []).filter((item) => item.$.name !== name);
  style.item.push({ $: { name, ...(targetApi ? { 'tools:targetApi': targetApi } : {}) }, _: value });
}

/**
 * - Avant Android 12 : la fenêtre a le fond uni, sans le logo d'Expo.
 * - Android 12 et plus : l'écran système garde ce fond et une icône transparente, sinon il
 *   afficherait l'icône de l'app puis le mot, à une autre place.
 * - AppTheme (posé par MainActivity avant le premier rendu) a le même fond : pas d'éclair blanc.
 */
export function applyLaunchStyles(styles) {
  for (const style of styles.resources.style ?? []) {
    const name = style.$.name;
    if (name !== 'AppTheme' && name !== 'Theme.App.SplashScreen') continue;
    setItem(style, 'android:windowBackground', background);
    setItem(style, 'android:windowSplashScreenBackground', background, '31');
    setItem(style, 'android:windowSplashScreenAnimatedIcon', '@android:color/transparent', '31');
  }
  return styles;
}

export default function withLaunchScreen(config) {
  config = withAndroidColors(config, (mod) => {
    mod.modResults = applyLaunchColor(mod.modResults, LAUNCH_BACKGROUND.light);
    return mod;
  });
  config = withAndroidColorsNight(config, (mod) => {
    mod.modResults = applyLaunchColor(mod.modResults, LAUNCH_BACKGROUND.dark);
    return mod;
  });
  return withAndroidStyles(config, (mod) => {
    mod.modResults = applyLaunchStyles(mod.modResults);
    return mod;
  });
}
