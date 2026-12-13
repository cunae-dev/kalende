// Visite guidée après l'accueil d'un nouveau foyer (GuidedTour.svelte du web) :
// présente abonnements et revenus une fois par compte, en respectant la préférence de mouvement réduit.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Section } from '../icons';
import { t, tourSteps } from '../shared';
import { useTheme } from '../theme';
import { Button, Card, Heading, Txt, styles as ui } from '../ui';

export function GuidedTour({ visible, onNavigate, onClose }: {
  visible: boolean;
  onNavigate: (section: Section) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const [still, setStill] = useState(false);
  const step = tourSteps[index] ?? tourSteps[0];
  const last = index >= tourSteps.length - 1;

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill, () => undefined);
  }, []);

  useEffect(() => {
    if (!visible) {
      setIndex(0);
      return;
    }
    if (step) onNavigate(step.section);
  }, [onNavigate, step, visible]);

  if (!step) return null;

  return (
    <Modal visible={visible} transparent animationType={still ? 'none' : 'fade'}
      onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.backdrop, { paddingBottom: insets.bottom + 72, paddingTop: insets.top + 16 }]}>
        <View accessibilityViewIsModal style={styles.wrap}>
          <Card tinted style={[styles.card, { shadowColor: '#000' }]}>
            <Txt weight="bold" size={13} style={{ color: colors.accent }}>
              {t('tour.progress', { step: index + 1, total: tourSteps.length })}
            </Txt>
            <Heading level={2}>{t(step.title)}</Heading>
            <Txt>{t(step.text)}</Txt>
            <View style={[ui.row, { justifyContent: 'space-between', marginTop: 4 }]}>
              <Button compact kind="text" label={t('tour.skip')} onPress={onClose} />
              <View style={ui.row}>
                {index > 0 ? (
                  <Button compact kind="secondary" label={t('tour.previous')} onPress={() => setIndex(index - 1)} />
                ) : null}
                <Button compact label={last ? t('tour.finish') : t('tour.next')}
                  onPress={() => (last ? onClose() : setIndex(index + 1))} />
              </View>
            </View>
          </Card>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
  },
  wrap: { width: '100%' },
  card: {
    borderWidth: 2,
    elevation: 6,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
});
