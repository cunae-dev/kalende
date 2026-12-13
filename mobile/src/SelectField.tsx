import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { filterOptions, t } from './shared';
import { useTheme } from './theme';
import { m } from './texts';
import { Button, Heading, ModalBackdrop, Txt, styles as ui, type Option } from './ui';

/**
 * Liste déroulante avec recherche (ReferenceSelect du web, #92/#104) : le champ montre le choix, ou
 * « + Légende » ; un toucher ouvre un panneau depuis le bas, avec la recherche et « Créer « X » ».
 */
export function SelectField({ legend, options, value, onChange, noneLabel, onCreate, error }: {
  legend: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  noneLabel?: string;
  onCreate?: (name: string) => Promise<Option>;
  error?: string[];
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState('');
  const chosen = options.find((option) => option.value === value);
  const shown = filterOptions(options, query);
  const text = query.trim();
  const canCreate = !!onCreate && !!text && !options.some((o) => o.label.toLowerCase() === text.toLowerCase());

  function close() {
    if (!busy) setOpen(false);
  }

  function pick(next: string) {
    onChange(next);
    setOpen(false);
  }

  async function create() {
    if (!onCreate || busy || !text) return;
    setBusy(true);
    setAddError('');
    try {
      pick((await onCreate(text)).value);
    } catch (cause) {
      setAddError(cause instanceof Error ? cause.message : t('chips.addFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={ui.field}>
      <Txt weight="semibold">{legend}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={m('field.value', { label: legend, value: chosen?.label ?? noneLabel ?? '—' })}
        onPress={() => { setQuery(''); setAddError(''); setOpen(true); }}
        style={[ui.input, styles.select, { backgroundColor: colors.surface, borderColor: error?.length ? colors.error : colors.controlBorder }]}>
        <Txt tone={chosen ? 'text' : 'accent'} weight={chosen ? 'regular' : 'semibold'} style={ui.grow} numberOfLines={1}>
          {chosen ? chosen.label : `+ ${legend}`}
        </Txt>
        <Txt tone="muted">▾</Txt>
      </Pressable>
      {error?.map((message) => <Txt key={message} tone="error" size={13}>{message}</Txt>)}
      <Modal visible={open} transparent animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
        <KeyboardAvoidingView style={ui.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.backdrop}>
            <ModalBackdrop onClose={close} />
            <View accessibilityViewIsModal
              style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: insets.bottom + 12 }]}>
              <View style={[ui.row, { flexWrap: 'nowrap' }]}>
                <Heading level={3} style={ui.grow}>{legend}</Heading>
                <Button compact kind="text" label={t('common.close')} disabled={busy} onPress={close} />
              </View>
              <TextInput autoFocus editable={!busy} value={query} onChangeText={setQuery} placeholder={t('chips.search')}
                accessibilityLabel={t('chips.searchIn', { legend })} placeholderTextColor={colors.muted}
                onSubmitEditing={() => { if (!busy) void (canCreate ? create() : shown[0] && pick(shown[0].value)); }}
                style={[ui.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.controlBorder }]} />
              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 320 }}>
                {canCreate ? (
                  <Pressable accessibilityRole="button" onPress={create} disabled={busy}
                    style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.tint }]}>
                    <Txt tone="accent" weight="semibold">{busy ? t('chips.adding') : `+ ${t('chips.add')} « ${text} »`}</Txt>
                  </Pressable>
                ) : null}
                {noneLabel && !text ? (
                  <Option label={noneLabel} selected={value === ''} disabled={busy} onPress={() => pick('')} />
                ) : null}
                {shown.map((option) => (
                  <Option key={option.value} label={option.label} selected={option.value === value} disabled={busy} onPress={() => pick(option.value)} />
                ))}
                {text && shown.length === 0 && !canCreate ? <Txt tone="muted">{t('chips.noResult', { query: text })}</Txt> : null}
              </ScrollView>
              {addError ? <Txt tone="error" size={13}>{addError}</Txt> : null}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function Option({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }} disabled={disabled} aria-checked={selected} onPress={onPress}
      style={({ pressed }) => [styles.option, { borderTopColor: colors.border }, (pressed || selected) && { backgroundColor: colors.tint }]}>
      <Txt weight={selected ? 'semibold' : 'regular'} tone={selected ? 'accent' : 'text'} style={ui.grow}>{label}</Txt>
      {selected ? <Txt tone="accent" weight="bold">✓</Txt> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  select: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, borderTopWidth: 1, borderRadius: 6 },
});
