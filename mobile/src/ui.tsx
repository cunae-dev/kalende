// Composants de base, repris des styles du web (app.css) : boutons à arrondi .25rem, champs à
// bordure contrastée, pastilles de choix, cartes à bord fin, messages d'erreur et d'alerte.
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput,
  View, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, useTheme } from './theme';
import { filterOptions, t } from './shared';

/** Taille de base du web : 15 px. */
export const base = 15;

type Tone = 'text' | 'muted' | 'accent' | 'error';

export function Txt({ style, tone = 'text', weight = 'regular', size = base, ...props }: TextProps & {
  tone?: Tone; weight?: keyof typeof font; size?: number;
}) {
  const { colors } = useTheme();
  return (
    <Text {...props} style={[{ color: colors[tone], fontFamily: font[weight], fontSize: size, lineHeight: size * 1.45 }, style]} />
  );
}

export function Heading({ children, level = 2, style }: { children: ReactNode; level?: 1 | 2 | 3; style?: StyleProp<TextStyle> }) {
  const size = level === 1 ? 28 : level === 2 ? 19 : 15;
  return (
    <Txt accessibilityRole="header" weight="semibold" size={size}
      style={[{ letterSpacing: level === 1 ? -0.9 : -0.3, lineHeight: size * 1.2 }, style]}>{children}</Txt>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'text';

export function Button({ label, onPress, kind = 'primary', disabled, busy, compact, accessibilityLabel, style, icon }: {
  label: string;
  onPress?: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  busy?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  icon?: ReactNode;
}) {
  const { colors } = useTheme();
  const palette = {
    primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.accent, border: colors.controlBorder },
    text: { bg: 'transparent', fg: colors.accent, border: 'transparent' },
  }[kind];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      hitSlop={compact ? 4 : 0}
      style={({ pressed }) => [
        styles.button,
        compact && styles.compact,
        kind === 'text' && styles.textButton,
        { backgroundColor: palette.bg, borderColor: palette.border, opacity: off ? 0.65 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={palette.fg} /> : icon}
      {label ? <Txt weight="semibold" size={compact ? 14 : base}
        style={[{ color: palette.fg, textAlign: 'center' }, kind === 'text' && { textDecorationLine: 'underline' }]}>
        {label}
      </Txt> : null}
    </Pressable>
  );
}

export function Card({ children, style, tinted }: { children: ReactNode; style?: StyleProp<ViewStyle>; tinted?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[
      styles.card,
      tinted
        ? { backgroundColor: colors.tint, borderColor: colors.tintBorder, borderWidth: 2 }
        : { backgroundColor: colors.surface, borderColor: colors.border },
      style,
    ]}>
      {children}
    </View>
  );
}

export function Field({ label, error, help, style, ...input }: TextInputProps & {
  label: string; error?: string[] | string; help?: string; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const messages = typeof error === 'string' ? [error] : error ?? [];
  return (
    <View style={[styles.field, style]}>
      <Txt weight="semibold">{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        {...input}
        style={[styles.input, {
          color: colors.text, backgroundColor: colors.surface,
          borderColor: messages.length ? colors.error : colors.controlBorder,
        }]}
      />
      {help ? <Txt tone="muted" size={13}>{help}</Txt> : null}
      {messages.map((message) => <Txt key={message} tone="error" size={13}>{message}</Txt>)}
    </View>
  );
}

export function Message({ text, kind = 'status' }: { text?: string; kind?: 'status' | 'error' | 'alert' }) {
  const { colors } = useTheme();
  if (!text) return null;
  if (kind === 'alert') {
    return (
      <View accessibilityRole="alert" style={[styles.alert, { backgroundColor: colors.alertBg, borderLeftColor: colors.alertBorder }]}>
        <Txt style={{ color: colors.alertText }}>{text}</Txt>
      </View>
    );
  }
  return (
    <Txt accessibilityRole={kind === 'error' ? 'alert' : 'text'} accessibilityLiveRegion="polite"
      tone={kind === 'error' ? 'error' : 'text'}>{text}</Txt>
  );
}

export interface Option { value: string; label: string }

/**
 * Pastilles de choix (#49), avec recherche dès qu'il y a beaucoup d'options (#92) et une ligne
 * « Créer « X » » quand rien ne correspond.
 */
export function Chips({ legend, options, value, onChange, noneLabel, onCreate, addLabel, error, idle }: {
  legend: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  noneLabel?: string;
  onCreate?: (name: string) => Promise<Option>;
  addLabel?: string;
  error?: string[];
  /** Longues listes (devises) : sans recherche, seules ces valeurs s'affichent. */
  idle?: string[];
}) {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState('');
  const searchable = options.length > 8;
  const shown = (searchable ? filterOptions(options, query) : options)
    .filter((option) => query || !idle || idle.includes(option.value));
  const all: Option[] = noneLabel && !query ? [{ value: '', label: noneLabel }, ...shown] : shown;
  // La valeur choisie reste visible même si la recherche l'écarte.
  const chosen = options.find((option) => option.value === value);
  const list = chosen && !all.some((option) => option.value === value) ? [chosen, ...all] : all;

  async function create(name: string) {
    const text = name.trim();
    if (!text || !onCreate || busy) return;
    setBusy(true);
    setAddError('');
    try {
      const option = await onCreate(text);
      onChange(option.value);
      setAdding(false);
      setNewName('');
      setQuery('');
    } catch (cause) {
      setAddError(cause instanceof Error ? cause.message : t('chips.addFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={legend}>
      <Txt weight="semibold">{legend}</Txt>
      {searchable ? (
        <TextInput value={query} onChangeText={setQuery} placeholder={t('chips.search')}
          accessibilityLabel={t('chips.searchIn', { legend })} placeholderTextColor={colors.muted}
          style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.controlBorder }]} />
      ) : null}
      <View style={styles.chips}>
        {list.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable key={option.value || 'none'} accessibilityRole="radio" accessibilityState={{ checked: selected }}
              aria-checked={selected}
              onPress={() => onChange(option.value)}
              style={[styles.chip, {
                backgroundColor: selected ? colors.primary : colors.surface,
                borderColor: error?.length ? colors.error : selected ? colors.primary : colors.controlBorder,
              }]}>
              <Txt weight={selected ? 'semibold' : 'medium'} size={14} style={{ color: selected ? colors.onPrimary : colors.text }}>
                {option.label}
              </Txt>
            </Pressable>
          );
        })}
        {onCreate && query.trim() && !shown.some((o) => o.label.toLowerCase() === query.trim().toLowerCase()) ? (
          <Pressable accessibilityRole="button" onPress={() => create(query)} disabled={busy}
            style={[styles.chip, styles.chipAdd, { borderColor: colors.accent }]}>
            <Txt tone="accent" weight="semibold" size={14}>{busy ? t('chips.adding') : `+ « ${query.trim()} »`}</Txt>
          </Pressable>
        ) : null}
        {onCreate && !adding && !query ? (
          <Pressable accessibilityRole="button" onPress={() => setAdding(true)}
            style={[styles.chip, styles.chipAdd, { borderColor: colors.accent }]}>
            <Txt tone="accent" weight="semibold" size={14}>{addLabel ?? t('chips.addMasculine')}</Txt>
          </Pressable>
        ) : null}
      </View>
      {searchable && query && shown.length === 0 && !onCreate ? <Txt tone="muted">{t('chips.noResult', { query })}</Txt> : null}
      {adding ? (
        <View style={styles.row}>
          <TextInput autoFocus value={newName} onChangeText={setNewName} onSubmitEditing={() => create(newName)}
            accessibilityLabel={t('chips.newName', { legend })} placeholderTextColor={colors.muted} maxLength={100}
            style={[styles.input, styles.grow, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.controlBorder }]} />
          <Button compact label={busy ? t('chips.adding') : t('chips.add')} disabled={busy || !newName.trim()} onPress={() => create(newName)} />
          <Button compact kind="text" label={t('common.cancel')} onPress={() => { setAdding(false); setNewName(''); }} />
        </View>
      ) : null}
      {addError ? <Txt tone="error" size={13}>{addError}</Txt> : null}
      {error?.map((message) => <Txt key={message} tone="error" size={13}>{message}</Txt>)}
    </View>
  );
}

/** Écran de saisie plein écran (formulaires), avec titre, fermeture et clavier pris en compte. */
export function Sheet({ visible, title, subtitle, onClose, children }: {
  visible: boolean; title: string; subtitle?: string; onClose: () => void; children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.flex, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
        <View style={[styles.sheetHead, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
          <View style={styles.grow}>
            <Heading level={2}>{title}</Heading>
            {subtitle ? <Txt tone="muted">{subtitle}</Txt> : null}
          </View>
          <Button compact kind="secondary" label={t('common.close')} onPress={onClose} />
        </View>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? undefined : 'height'}>
          <ScrollView contentContainerStyle={[styles.sheetBody, { paddingBottom: 24 + insets.bottom }]}
            keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/** Interrupteur à cocher (checkbox du web). */
export function Check({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value, disabled }} disabled={disabled}
      onPress={() => onChange(!value)} style={[styles.row, { minHeight: 44, opacity: disabled ? 0.6 : 1 }]}>
      <View style={[styles.box, { borderColor: value ? colors.primary : colors.controlBorder, backgroundColor: value ? colors.primary : colors.surface }]}>
        {value ? <Txt weight="bold" size={13} style={{ color: colors.onPrimary, lineHeight: 16 }}>✓</Txt> : null}
      </View>
      <Txt weight="semibold" style={styles.grow}>{label}</Txt>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  stack: { gap: 12 },
  button: {
    minHeight: 44, borderWidth: 1, borderRadius: 4, paddingHorizontal: 14, paddingVertical: 8,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  compact: { minHeight: 40, minWidth: 40, paddingHorizontal: 12, paddingVertical: 6 },
  textButton: { paddingHorizontal: 6 },
  card: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 10 },
  field: { gap: 5 },
  input: {
    minHeight: 44, borderWidth: 1, borderRadius: 4, paddingHorizontal: 9, paddingVertical: 8,
    fontFamily: font.regular, fontSize: base,
  },
  alert: { borderLeftWidth: 4, paddingVertical: 10, paddingHorizontal: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, borderWidth: 1, borderRadius: 20, paddingHorizontal: 13, justifyContent: 'center' },
  chipAdd: { borderStyle: 'dashed', backgroundColor: 'transparent' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  sheetBody: { padding: 16, gap: 16 },
  proBadge: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 1, alignSelf: 'flex-start' },
  box: { width: 22, height: 22, borderWidth: 2, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
});

/** Le bouton de fermeture visible reste le seul contrôle de fond pour le lecteur d’écran. */
export function ModalBackdrop({ onClose }: { onClose: () => void }) {
  return <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false}
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}

/** Badge « Pro » (#105) : texte et couleur prune, jamais la couleur seule. */
export function ProBadge() {
  const { colors } = useTheme();
  return (
    <View style={[styles.proBadge, { borderColor: colors.pro, backgroundColor: colors.proTint }]}>
      <Txt weight="bold" size={11} style={{ color: colors.pro, lineHeight: 14 }}>{t('pro.badge')}</Txt>
    </View>
  );
}
