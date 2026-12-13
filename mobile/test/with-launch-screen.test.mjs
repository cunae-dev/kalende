import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLaunchColor, applyLaunchStyles, LAUNCH_BACKGROUND, LAUNCH_COLOR_NAME } from '../plugins/with-launch-screen.mjs';

const styles = () => ({
  resources: {
    style: [
      { $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [{ $: { name: 'colorPrimary' }, _: '@color/colorPrimary' }] },
      { $: { name: 'Theme.App.SplashScreen', parent: 'AppTheme' }, item: [{ $: { name: 'android:windowBackground' }, _: '@drawable/splashscreen_logo' }] },
      { $: { name: 'Autre' }, item: [] },
    ],
  },
});

const items = (style) => Object.fromEntries(style.item.map((item) => [item.$.name, item._]));

test('écran natif et AppTheme : fond uni de l’app, sans logo, icône transparente sur Android 12+', () => {
  const result = applyLaunchStyles(styles()).resources.style;
  for (const style of result.slice(0, 2)) {
    const values = items(style);
    assert.equal(values['android:windowBackground'], `@color/${LAUNCH_COLOR_NAME}`);
    assert.equal(values['android:windowSplashScreenBackground'], `@color/${LAUNCH_COLOR_NAME}`);
    assert.equal(values['android:windowSplashScreenAnimatedIcon'], '@android:color/transparent');
    assert.equal(style.item.filter((item) => item.$.name === 'android:windowBackground').length, 1);
    assert.equal(style.item.find((item) => item.$.name === 'android:windowSplashScreenBackground').$['tools:targetApi'], '31');
  }
  assert.equal(items(result[0]).colorPrimary, '@color/colorPrimary');
  assert.deepEqual(result[2].item, []);
});

test('couleur du fond : claire par défaut, sombre en mode nuit', () => {
  assert.deepEqual(LAUNCH_BACKGROUND, { light: '#f5f6f8', dark: '#17181b' });
  const colors = applyLaunchColor({ resources: { color: [{ $: { name: LAUNCH_COLOR_NAME }, _: '#FFFFFF' }] } }, LAUNCH_BACKGROUND.dark);
  assert.deepEqual(colors.resources.color, [{ $: { name: LAUNCH_COLOR_NAME }, _: '#17181b' }]);
});
