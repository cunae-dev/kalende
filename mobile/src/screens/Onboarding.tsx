// Accueil d'un nouveau foyer (#104, Onboarding.svelte du web) : bienvenue, moyens de paiement, c'est prêt.
// Chaque moyen de paiement est un simple nom ajouté tout de suite par l'API ; jamais de numéro de carte.
// Animations natives (Animated), aucune quand le système demande moins de mouvement.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import { defaultReferences, missingDefaultReferences } from '../default-references';
import {
  alreadyAdded, apiMessage, locale, onboardingSteps, remainingSuggestions, stepNumber, suggestionKeys, t, tp,
  type OnboardingStep, type Reference,
} from '../shared';
import { m } from '../texts';
import { useTheme } from '../theme';
import { Button, Card, Check, Field, Heading, Message, Txt, styles as ui } from '../ui';

export function Onboarding({ household, displayName, onFinish }: {
  household: string; displayName: string; onFinish: () => void;
}) {
  const { api } = useApp();
  const { colors } = useTheme();
  const [step, setStep] = useState<OnboardingStep>('welcome');
  const [methods, setMethods] = useState<Reference[]>([]);
  const [categories, setCategories] = useState<Reference[]>([]);
  const [incomeTypes, setIncomeTypes] = useState<Reference[]>([]);
  const [referencesReady, setReferencesReady] = useState(false);
  const [referencesError, setReferencesError] = useState('');
  const [wantCategories, setWantCategories] = useState(true);
  const [wantIncomeTypes, setWantIncomeTypes] = useState(true);
  const [loadingDefaults, setLoadingDefaults] = useState(false);
  const [defaultsFeedback, setDefaultsFeedback] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [announce, setAnnounce] = useState('');
  const [still, setStill] = useState(false);
  const appear = useRef(new Animated.Value(0)).current;

  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setStill, () => undefined); }, []);

  const loadReferences = useCallback(async () => {
    setReferencesError('');
    try {
      const [pm, cat, inc] = await Promise.all([
        api.references('payment-methods'),
        api.references('categories'),
        api.references('income-types'),
      ]);
      setMethods(pm);
      setCategories(cat);
      setIncomeTypes(inc);
      setReferencesReady(true);
    } catch (cause) {
      setReferencesError(apiMessage(cause, t('app.refreshFailed')));
    }
  }, [api]);

  useEffect(() => {
    void loadReferences();
  }, [loadReferences]);

  const lang = locale();
  const missingCategories = missingDefaultReferences(categories, defaultReferences('categories', lang));
  const missingIncomeTypes = missingDefaultReferences(incomeTypes, defaultReferences('income-types', lang));

  async function loadSelectedDefaults() {
    if (loadingDefaults) return;
    const toAddCategories = wantCategories ? missingCategories : [];
    const toAddIncomes = wantIncomeTypes ? missingIncomeTypes : [];
    if (toAddCategories.length === 0 && toAddIncomes.length === 0) return;
    setLoadingDefaults(true);
    setError('');
    setDefaultsFeedback('');
    let added = 0;
    const nextCategories = [...categories];
    const nextIncomes = [...incomeTypes];
    try {
      for (const label of toAddCategories) {
        const created = await api.addReference('categories', label);
        nextCategories.push(created);
        added += 1;
      }
      for (const label of toAddIncomes) {
        const created = await api.addReference('income-types', label);
        nextIncomes.push(created);
        added += 1;
      }
      setDefaultsFeedback(m('onboarding.defaults.loaded', { count: added }));
    } catch (cause) {
      setError(apiMessage(cause, t('chips.addFailed')));
    } finally {
      if (nextCategories.length > categories.length) setCategories(nextCategories);
      if (nextIncomes.length > incomeTypes.length) setIncomeTypes(nextIncomes);
      setLoadingDefaults(false);
    }
  }

  // Chaque étape arrive en fondu, avec un léger glissement.
  useEffect(() => {
    appear.setValue(still ? 1 : 0);
    if (!still) Animated.timing(appear, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [step, still, appear]);

  const suggestions = remainingSuggestions(suggestionKeys.map((key) => ({ key, label: t(key) })), methods);

  function go(next: OnboardingStep) {
    setError('');
    setStep(next);
  }

  async function add(label: string) {
    const value = label.trim();
    if (!value || busy) return;
    if (alreadyAdded(value, methods)) {
      setError(t('onboarding.duplicate', { name: value }));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const created = await api.addReference('payment-methods', value);
      setMethods((list) => [...list, created]);
      setAnnounce(t('onboarding.added', { name: created.name }));
      if (value === name.trim()) setName('');
    } catch (cause) {
      setError(apiMessage(cause, t('chips.addFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function remove(method: Reference) {
    if (removing) return;
    setRemoving(method.id);
    setError('');
    try {
      await api.removeReference('payment-methods', method.id);
      setMethods((list) => list.filter(({ id }) => id !== method.id));
      setAnnounce(t('onboarding.removed', { name: method.name }));
    } catch (cause) {
      setError(apiMessage(cause, t('onboarding.removeFailed')));
    } finally {
      setRemoving(null);
    }
  }

  const current = stepNumber(step);

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <View style={ui.row} accessibilityLabel={t('onboarding.progress', { step: current, total: onboardingSteps.length })}>
          {onboardingSteps.map((item) => (
            <View key={item} style={[styles.dot, {
              backgroundColor: stepNumber(item) <= current ? colors.primary : colors.border,
              width: item === step ? 26 : 10,
            }]} />
          ))}
        </View>
        {step !== 'done' ? <Button compact kind="text" label={t('onboarding.skip')} onPress={onFinish} /> : null}
      </View>

      <Animated.View style={{ opacity: appear, transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }}>
        {step === 'welcome' ? (
          <Card style={styles.card}>
            <Heading level={1}>{t('onboarding.welcome.title', { name: displayName })}</Heading>
            <Txt>{t('onboarding.welcome.text', { household })}</Txt>
            {(['onboarding.welcome.point1', 'onboarding.welcome.point2', 'onboarding.welcome.point3'] as const).map((key) => (
              <View key={key} style={[ui.row, { flexWrap: 'nowrap', alignItems: 'flex-start' }]}>
                <View style={[styles.check, { backgroundColor: colors.tint, borderColor: colors.tintBorder }]}>
                  <Txt tone="accent" weight="bold" size={12} style={{ lineHeight: 16 }}>✓</Txt>
                </View>
                <Txt style={ui.grow}>{t(key)}</Txt>
              </View>
            ))}
            <Button label={t('onboarding.start')} onPress={() => go('methods')} />
          </Card>
        ) : null}

        {step === 'methods' ? (
          <Card style={styles.card}>
            <Heading level={2}>{t('onboarding.methods.title')}</Heading>
            <Txt tone="muted">{t('onboarding.methods.text')}</Txt>
            <View style={[ui.row, { alignItems: 'flex-end', flexWrap: 'nowrap' }]}>
              <Field label={t('onboarding.methods.label')} value={name} onChangeText={setName} maxLength={100}
                placeholder={t('onboarding.methods.placeholder')} onSubmitEditing={() => add(name)} style={ui.grow}
                returnKeyType="done" submitBehavior="submit" />
              <Button label={t('chips.add')} busy={busy} disabled={!name.trim()} onPress={() => add(name)} />
            </View>
            <Txt tone="muted" size={13}>{t('onboarding.methods.hint')}</Txt>
            <Message kind="error" text={error} />
            {suggestions.length ? (
              <View style={ui.stack}>
                <Txt weight="semibold">{t('onboarding.methods.suggestions')}</Txt>
                <View style={styles.chips}>
                  {suggestions.map(({ key, label }) => (
                    <Pressable key={key} accessibilityRole="button" disabled={busy} onPress={() => add(label)}
                      style={[styles.chip, { borderColor: colors.accent }]}>
                      <Txt tone="accent" weight="semibold" size={14}>+ {label}</Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            <Txt weight="semibold">{t('onboarding.methods.list')}</Txt>
            {methods.length ? methods.map((method) => (
              <View key={method.id} style={[styles.method, { borderColor: colors.border, backgroundColor: colors.bg }]}>
                <Txt style={ui.grow}>{method.name}</Txt>
                <Button compact kind="text" label="✕" accessibilityLabel={t('onboarding.remove', { name: method.name })}
                  busy={removing === method.id} onPress={() => remove(method)} />
              </View>
            )) : <Txt tone="muted">{t('onboarding.methods.empty')}</Txt>}
            <Txt accessibilityLiveRegion="polite" size={1} style={styles.hidden}>{announce}</Txt>

            <View style={[styles.defaultsBox, { borderColor: colors.border, backgroundColor: colors.bg }]}>
              <Heading level={3}>{m('onboarding.defaults.title')}</Heading>
              <Txt tone="muted" size={13}>{m('onboarding.defaults.text')}</Txt>
              {referencesError ? (
                <View style={ui.stack}>
                  <Message kind="error" text={referencesError} />
                  <Button compact kind="secondary" label={t('app.retry')} onPress={() => void loadReferences()} />
                </View>
              ) : !referencesReady ? (
                <Txt tone="muted" size={13}>{t('common.loading')}</Txt>
              ) : missingIncomeTypes.length === 0 && missingCategories.length === 0 ? (
                <Txt tone="muted" size={13}>{m('onboarding.defaults.allPresent')}</Txt>
              ) : (
                <>
                  {missingIncomeTypes.length > 0 ? (
                    <Check
                      label={m('onboarding.defaults.incomeTypes', { count: missingIncomeTypes.length })}
                      value={wantIncomeTypes}
                      onChange={setWantIncomeTypes}
                      disabled={loadingDefaults}
                    />
                  ) : null}
                  {missingCategories.length > 0 ? (
                    <Check
                      label={m('onboarding.defaults.categories', { count: missingCategories.length })}
                      value={wantCategories}
                      onChange={setWantCategories}
                      disabled={loadingDefaults}
                    />
                  ) : null}
                  <Button
                    kind="secondary"
                    label={m('onboarding.defaults.load')}
                    busy={loadingDefaults}
                    disabled={loadingDefaults || (!wantIncomeTypes && !wantCategories)}
                    onPress={() => void loadSelectedDefaults()}
                  />
                </>
              )}
              <Message text={defaultsFeedback} />
            </View>

            <View style={ui.row}>
              <Button kind="secondary" label={t('onboarding.back')} onPress={() => go('welcome')} />
              <Button label={methods.length ? t('onboarding.next') : t('onboarding.later')} onPress={() => go('done')} style={ui.grow} />
            </View>
          </Card>
        ) : null}

        {step === 'done' ? (
          <Card style={styles.card}>
            <View style={[styles.big, { backgroundColor: colors.primary }]}>
              <Txt weight="bold" size={30} style={{ color: colors.onPrimary, lineHeight: 36 }}>✓</Txt>
            </View>
            <Heading level={1}>{t('onboarding.done.title')}</Heading>
            <Txt>
              {methods.length
                ? tp('onboarding.done.textOne', 'onboarding.done.textOther', methods.length)
                : t('onboarding.done.none')}
            </Txt>
            <Txt tone="muted">{t('onboarding.done.later')}</Txt>
            <Button label={t('onboarding.finish')} onPress={onFinish} />
          </Card>
        ) : null}
      </Animated.View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16, paddingBottom: 32 },
  defaultsBox: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 8 },
  card: { gap: 14, padding: 20 },
  dot: { height: 10, borderRadius: 5 },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, paddingHorizontal: 13, justifyContent: 'center' },
  method: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8, paddingLeft: 12 },
  big: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  hidden: { position: 'absolute', opacity: 0, height: 1, width: 1 },
});
