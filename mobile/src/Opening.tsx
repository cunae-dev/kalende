// Écran d'ouverture : « Kalende » en fondu sur le fond de l'écran de démarrage natif
// (plugins/with-launch-screen.mjs), puis fondu sortant qui laisse voir l'app déjà rendue dessous.
// Les lecteurs d'écran entendent « Chargement de Kalende… » ; pas de fondu si les animations
// sont réduites sur le téléphone.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useColorScheme } from 'react-native';
import { nextOpeningPhase, OPENING_COLORS, OPENING_FONT, OPENING_TIMING, type OpeningPhase } from './opening';

export function Opening({ ready, label, onDone }: {
  /** L'app est prête à s'afficher (stockage lu, serveur et session vérifiés). */
  ready: boolean;
  /** Texte lu par le lecteur d'écran à la place du mot. */
  label: string;
  onDone: () => void;
}) {
  // Thème du téléphone, comme l'écran natif qui précède (le choix fait dans l'app n'est pas encore lu).
  const colors = OPENING_COLORS[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const word = useRef(new Animated.Value(0)).current;
  const cover = useRef(new Animated.Value(1)).current;
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<OpeningPhase>('in');
  const [stepDone, setStepDone] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => { if (active) setReduceMotion(enabled); })
      .catch(() => { if (active) setReduceMotion(false); });
    return () => { active = false; };
  }, []);

  // Une animation par phase ; sa fin fait passer à la phase suivante.
  useEffect(() => {
    if (reduceMotion === null) return;
    if (reduceMotion) {
      word.setValue(1);
      return;
    }
    const animation = phase === 'in'
      ? Animated.timing(word, { toValue: 1, duration: OPENING_TIMING.fadeIn, easing: Easing.out(Easing.quad), useNativeDriver: true })
      : phase === 'hold'
        ? Animated.delay(OPENING_TIMING.hold)
        : phase === 'out'
          ? Animated.timing(cover, { toValue: 0, duration: OPENING_TIMING.fadeOut, easing: Easing.in(Easing.quad), useNativeDriver: true })
          : null;
    if (!animation) return;
    animation.start(({ finished }) => { if (finished) setStepDone(true); });
    return () => animation.stop();
  }, [phase, reduceMotion, word, cover]);

  useEffect(() => {
    if (reduceMotion === null) return;
    const next = nextOpeningPhase(phase, { ready, reduceMotion, stepDone });
    if (next === phase) return;
    setStepDone(false);
    setPhase(next);
  }, [phase, ready, reduceMotion, stepDone]);

  useEffect(() => {
    if (phase === 'done') onDone();
  }, [phase, onDone]);

  if (phase === 'done') return null;
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      pointerEvents={phase === 'out' ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colors.bg, opacity: cover }]}
    >
      <Animated.Text
        importantForAccessibility="no"
        allowFontScaling={false}
        style={[styles.word, { color: colors.word, opacity: word }]}
      >
        Kalende
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: 'center', justifyContent: 'center' },
  word: { fontFamily: OPENING_FONT, fontSize: 44, lineHeight: 52, letterSpacing: -1.3 },
});
