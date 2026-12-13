// Champs propres aux formulaires Kalende : date (petit calendrier, sans module natif), fréquence
// (PeriodPicker du web) et montant avec devise (CurrencySelect du web).
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Button, ModalBackdrop, Chips, Txt, styles as ui } from './ui';
import { useTheme } from './theme';
import { m } from './texts';
import { isDate, weekdayHeaders } from './date-utils.ts';
import { dateLabel, monthView, shiftMonth, t, type Currencies, type Schedule } from './shared';

export { isDate };

export function DateField({ label, value, onChange, optional, error, today }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
  error?: string[];
  today: string;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState((value || today).slice(0, 7));
  const view = monthView(month);
  const weekdays = weekdayHeaders();
  const messages = error ?? [];

  function show() {
    setMonth((value || today).slice(0, 7));
    setOpen(true);
  }

  return (
    <View style={ui.field}>
      <Txt weight="semibold">{label}</Txt>
      <View style={ui.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={m('field.value', { label, value: value ? dateLabel(value, { dateStyle: 'full' }) : '—' })}
          onPress={show}
          style={[ui.input, ui.grow, { justifyContent: 'center', backgroundColor: colors.surface, borderColor: messages.length ? colors.error : colors.controlBorder }]}>
          <Txt tone={value ? 'text' : 'muted'}>{value ? dateLabel(value, { dateStyle: 'long' }) : '—'}</Txt>
        </Pressable>
        {optional && value ? <Button compact kind="text" label={m('field.clear')} onPress={() => onChange('')} /> : null}
      </View>
      {messages.map((message) => <Txt key={message} tone="error" size={13}>{message}</Txt>)}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <ModalBackdrop onClose={() => setOpen(false)} />
          <View accessibilityViewIsModal style={[styles.picker, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.pickerHead}>
              <Button compact kind="secondary" label="‹" accessibilityLabel={t('cal.previous')} onPress={() => setMonth(shiftMonth(month, -1))} />
              <Txt weight="semibold" size={16} style={styles.center}>{dateLabel(view.from, { month: 'long', year: 'numeric' })}</Txt>
              <Button compact kind="secondary" label="›" accessibilityLabel={t('cal.next')} onPress={() => setMonth(shiftMonth(month, 1))} />
            </View>
            <View style={styles.week}>
              {weekdays.map((day, index) => <Txt key={index} tone="muted" size={12} style={styles.cell}>{day}</Txt>)}
            </View>
            {view.weeks.map((week, row) => (
              <View key={row} style={styles.week}>
                {week.map((day, column) => {
                  if (!day) return <View key={column} style={styles.cell} />;
                  const selected = day === value;
                  return (
                    <Pressable key={column} accessibilityRole="button" accessibilityState={{ selected }}
                      accessibilityLabel={dateLabel(day, { dateStyle: 'full' })}
                      onPress={() => { onChange(day); setOpen(false); }}
                      style={[styles.cell, styles.day, selected && { backgroundColor: colors.primary },
                        day === today && !selected && { borderColor: colors.accent, borderWidth: 1 }]}>
                      <Txt weight={selected ? 'bold' : 'medium'} style={{ color: selected ? colors.onPrimary : colors.text }}>
                        {Number(day.slice(-2))}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Button compact kind="text" label={m('field.today')} onPress={() => { onChange(today); setOpen(false); }} />
              <Button compact kind="secondary" label={t('common.cancel')} onPress={() => setOpen(false)} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

type Unit = Schedule['cycleUnit'];

export function PeriodField({ unit, interval, onChange, error }: {
  unit: Unit; interval: number; onChange: (unit: Unit, interval: number) => void; error?: string[];
}) {
  const { colors } = useTheme();
  const [custom, setCustom] = useState(interval !== 1);
  const [text, setText] = useState(String(interval === 1 ? 2 : interval));
  const frequency = custom ? 'custom' : unit;

  function pick(value: string) {
    if (value === 'custom') {
      setCustom(true);
      onChange(unit, Math.max(1, Number(text) || 2));
    } else {
      setCustom(false);
      onChange(value as Unit, 1);
    }
  }

  return (
    <View style={ui.stack}>
      <Chips legend={t('period.legend')} value={frequency} onChange={pick} error={error}
        options={[
          { value: 'month', label: t('period.month') },
          { value: 'year', label: t('period.year') },
          { value: 'week', label: t('period.week') },
          { value: 'custom', label: t('period.custom') },
        ]} />
      {custom ? (
        <View style={ui.row}>
          <Txt weight="semibold">{t('period.every')}</Txt>
          <TextInput value={text} keyboardType="number-pad" maxLength={3} accessibilityLabel={t('period.every')}
            onChangeText={(next) => { setText(next); const n = Number(next); if (Number.isInteger(n) && n >= 1) onChange(unit, n); }}
            style={[ui.input, { width: 70, color: colors.text, backgroundColor: colors.surface, borderColor: colors.controlBorder }]} />
          <Chips legend={t('period.unit')} value={unit} onChange={(next) => onChange(next as Unit, Math.max(1, Number(text) || 2))}
            options={[
              { value: 'week', label: t('period.unit.week') },
              { value: 'month', label: t('period.unit.month') },
              { value: 'year', label: t('period.unit.year') },
            ]} />
        </View>
      ) : null}
    </View>
  );
}

export function AmountField({ label, value, onChange, currency, onCurrency, currencies, fixed, error }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  currency: string;
  onCurrency?: (code: string) => void;
  currencies: Currencies | null;
  fixed?: boolean;
  error?: string[];
}) {
  const { colors } = useTheme();
  const codes = currencies?.currencies.map(({ code }) => code) ?? [];
  const choices = [...new Set([currency, ...(currencies ? [currencies.householdCurrency] : []), ...codes])];
  const messages = error ?? [];
  return (
    <View style={ui.field}>
      <Txt weight="semibold">{label}</Txt>
      {/* Devise dans un encadré à côté du montant, comme sur le web (0.7). */}
      <View style={[styles.amount, { borderColor: messages.length ? colors.error : colors.controlBorder, backgroundColor: colors.surface }]}>
        <TextInput value={value} onChangeText={onChange} keyboardType="decimal-pad" placeholder={t('money.placeholder')}
          accessibilityLabel={label} placeholderTextColor={colors.muted}
          style={[ui.grow, styles.amountInput, { color: colors.text }]} />
        <View style={[styles.currency, { borderLeftColor: colors.border, backgroundColor: colors.tint }]}>
          <Txt weight="semibold" tone="accent">{currency}</Txt>
        </View>
      </View>
      {!fixed && onCurrency && choices.length > 1 ? (
        <Chips legend={t('currency.label')} value={currency} onChange={onCurrency}
          idle={[...new Set([currency, currencies?.householdCurrency ?? currency, 'EUR', 'USD', 'GBP', 'CHF'])]}
          options={choices.map((code) => ({ value: code, label: code }))} />
      ) : null}
      {messages.map((message) => <Txt key={message} tone="error" size={13}>{message}</Txt>)}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  picker: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 6 },
  pickerHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  center: { flex: 1, textAlign: 'center' },
  week: { flexDirection: 'row' },
  cell: { flex: 1, textAlign: 'center', alignItems: 'center', justifyContent: 'center', minHeight: 40 },
  day: { borderRadius: 20, margin: 1 },
  amount: { flexDirection: 'row', borderWidth: 1, borderRadius: 4, overflow: 'hidden', minHeight: 44 },
  amountInput: { paddingHorizontal: 9, fontFamily: 'Manrope-400', fontSize: 15 },
  currency: { paddingHorizontal: 12, justifyContent: 'center', borderLeftWidth: 1 },
});
