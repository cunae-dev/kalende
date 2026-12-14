import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { LAUNCH_BACKGROUND } from '../plugins/with-launch-screen.mjs';
import { nextOpeningPhase, OPENING_COLORS, OPENING_FONT, OPENING_TIMING, openingDuration } from '../src/opening.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** Joue l'ouverture : chaque étape animée finit, `readyAt` donne l'étape où l'app devient prête. */
function run({ reduceMotion, readyAt }) {
  const phases = ['in'];
  let phase = 'in';
  for (let step = 0; step < 10 && phase !== 'done'; step += 1) {
    phase = nextOpeningPhase(phase, { ready: step >= readyAt, reduceMotion, stepDone: true });
    phases.push(phase);
  }
  return phases;
}

test('app déjà prête : fondu entrant, courte pause, fondu sortant, en moins d’une seconde', () => {
  assert.deepEqual(run({ reduceMotion: false, readyAt: 0 }), ['in', 'hold', 'out', 'done']);
  assert.ok(openingDuration(false) <= 1000, `durée ${openingDuration(false)} ms`);
  assert.ok(OPENING_TIMING.fadeIn > 0 && OPENING_TIMING.fadeOut > 0);
});

test('chargement plus long : le mot reste affiché jusqu’à ce que l’app soit prête', () => {
  assert.deepEqual(run({ reduceMotion: false, readyAt: 4 }), ['in', 'hold', 'hold', 'hold', 'hold', 'out', 'done']);
  assert.equal(nextOpeningPhase('hold', { ready: false, reduceMotion: false, stepDone: true }), 'hold');
  assert.equal(nextOpeningPhase('in', { ready: true, reduceMotion: false, stepDone: false }), 'in');
});

test('« Réduire les animations » : pas de fondu, affichage simple retiré dès que l’app est prête', () => {
  assert.equal(nextOpeningPhase('in', { ready: true, reduceMotion: true, stepDone: false }), 'done');
  assert.equal(nextOpeningPhase('in', { ready: false, reduceMotion: true, stepDone: false }), 'hold');
  assert.equal(nextOpeningPhase('hold', { ready: true, reduceMotion: true, stepDone: false }), 'done');
  assert.equal(openingDuration(true), 0);
});

test('le fond de l’ouverture est celui de l’écran natif et de l’app, en clair et en sombre', () => {
  assert.equal(OPENING_COLORS.light.bg, LAUNCH_BACKGROUND.light);
  assert.equal(OPENING_COLORS.dark.bg, LAUNCH_BACKGROUND.dark);
  const theme = read('../src/theme.tsx');
  assert.match(theme, new RegExp(`bg: '${LAUNCH_BACKGROUND.light}'`));
  assert.match(theme, new RegExp(`bg: '${LAUNCH_BACKGROUND.dark}'`));
  assert.match(theme, new RegExp(`brand: '${OPENING_COLORS.light.word}'.*dark: '${OPENING_COLORS.dark.word}'`, 's'));
});

test('Bricolage Grotesque est embarquée par expo-font avec sa licence', () => {
  const app = JSON.parse(read('../app.json'));
  const fontPlugin = app.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-font');
  assert.ok(fontPlugin[1].fonts.includes(`./assets/fonts/${OPENING_FONT}.ttf`));
  assert.ok(existsSync(new URL(`../assets/fonts/${OPENING_FONT}.ttf`, import.meta.url)));
  assert.match(read('../assets/fonts/OFL-bricolage-grotesque.txt'), /SIL Open Font License/);
  assert.ok(app.expo.plugins.includes('./plugins/with-launch-screen.mjs'));
});

test('lecteurs d’écran : l’ouverture annonce « Chargement de Kalende… » en FR et en EN', () => {
  const opening = read('../src/Opening.tsx');
  assert.match(opening, /accessibilityLabel=\{label\}/);
  assert.match(opening, /accessibilityRole="progressbar"/);
  assert.match(opening, /isReduceMotionEnabled/);
  assert.match(read('../src/App.tsx'), /<Opening ready=\{ready && opened\} label=\{t\('app\.loading'/);
  assert.match(read('../../web/src/lib/i18n/messages/fr.json'), /"app\.loading": "Chargement de Kalende…"/);
  assert.match(read('../../web/src/lib/i18n/messages/en.json'), /"app\.loading": "Loading Kalende…"/);
});
