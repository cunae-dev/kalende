import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import { createLatestRequest } from '../latest-request';
import {
  apiMessage, approxMoney, canGo, dateLabel, effectiveScope, emptyMonth, getFieldErrors, inputMoney,
  monthApprox, monthBounds, monthFigures, monthRemainder, parseCents, stepMonth, t, type FieldErrors, type MonthTotal,
} from '../shared';
import { useTheme } from '../theme';
import { Button, Card, Field, Message, ProBadge, Txt, styles as ui } from '../ui';
import { MonthGauge } from './MonthGauge';

export function MonthCard() {
  const { overview, admin, api, reload, scopeFilter } = useApp();
  const { colors } = useTheme();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<FieldErrors>(new Map());
  const [feedback, setFeedback] = useState('');
  // ‹ › changent le mois affiché (#109) ; null = mois courant, qui suit les rafraîchissements.
  const [shown, setShown] = useState<string | null>(null);
  const [other, setOther] = useState<MonthTotal | null>(null);
  const [monthLoading, setMonthLoading] = useState(false);
  const [monthError, setMonthError] = useState('');
  const [requests] = useState(createLatestRequest);

  const loadMonth = useCallback(async (wanted: string) => {
    if (!overview) return;
    const isCurrent = requests.start();
    setMonthLoading(true);
    setMonthError('');
    try {
      const [answer] = await api.month(wanted);
      if (isCurrent()) {
        setOther(answer ?? emptyMonth(wanted, overview.month.currency, overview.month.limitCents));
      }
    } catch (cause) {
      if (isCurrent()) setMonthError(apiMessage(cause, t('summary.monthFailed')));
    } finally {
      if (isCurrent()) setMonthLoading(false);
    }
  }, [api, overview, requests]);

  useEffect(() => {
    if (shown !== null) {
      if (shown === overview?.month.month) {
        setMonthLoading(false);
        setMonthError('');
        setShown(null);
      } else void loadMonth(shown);
    }
    return requests.invalidate;
  }, [loadMonth, overview?.month.month, requests, shown]);

  if (!overview) return null;
  const { household } = overview;
  const current = overview.month;
  const bounds = monthBounds(current.month, overview.startDates);
  const target = shown ?? current.month;
  const monthReady = target === current.month || other?.month === target;
  const month = target === current.month ? current : other ?? current;
  const filter = effectiveScope(scopeFilter, household.proEnabled ?? false);
  const figures = monthFigures(month, filter);
  const approx = monthApprox(month);
  const remainder = monthRemainder(figures);
  // Pro/perso (#105) : la limite ne porte que sur le perso ; le pro est affiché à part, sans limite.
  const scope = month.byScope ?? null;
  const title = dateLabel(`${target}-01`, { month: 'long', year: 'numeric' });

  function showMonth(next: string) {
    closeLimit();
    setFeedback('');
    requests.invalidate();
    setOther(null);
    setMonthError('');
    setMonthLoading(next !== current.month);
    setShown(next === current.month ? null : next);
  }

  function go(delta: -1 | 1) {
    if (canGo(target, delta, bounds)) showMonth(stepMonth(target, delta, bounds));
  }

  function closeLimit() {
    setEditing(false);
    setError('');
    setFields(new Map());
  }

  async function save() {
    if (busy) return;
    const text = value.trim();
    const cents = parseCents(text);
    if (text && cents === null) {
      setError(t('summary.invalidAmount'));
      return;
    }
    setBusy(true);
    setError('');
    setFields(new Map());
    try {
      await api.setLimit(cents);
      setFeedback(cents === null ? t('summary.limitRemoved') : t('summary.limitSaved'));
      setEditing(false);
      await reload();
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('summary.saveFailed')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card tinted style={styles.card}>
      <View style={styles.monthNav}>
        <Button compact kind="secondary" label="‹" accessibilityLabel={t('summary.previousMonth')}
          disabled={!canGo(target, -1, bounds)} onPress={() => go(-1)} />
        <Txt accessibilityRole="header" accessibilityLiveRegion="polite" weight="semibold" size={17}
          style={styles.monthTitle}>{title}</Txt>
        <Button compact kind="secondary" label="›" accessibilityLabel={t('summary.nextMonth')}
          disabled={!canGo(target, 1, bounds)} onPress={() => go(1)} />
      </View>
      {shown ? (
        <Button compact kind="text" label={t('summary.thisMonth')} onPress={() => showMonth(current.month)} style={styles.thisMonth} />
      ) : null}
      {monthError ? (
        <View style={ui.row}>
          <Message kind="error" text={monthError} />
          <Button compact kind="secondary" label={t('app.retry')} onPress={() => shown && loadMonth(shown)} />
        </View>
      ) : null}
      {monthLoading && !monthReady ? <Txt tone="muted">{t('app.refreshing')}</Txt> : null}
      {monthReady ? (
        <MonthGauge
          month={month}
          loading={monthLoading}
          filter={filter}
          action={admin && !editing && !busy ? (
            <Button compact kind="text" label={household.monthlyLimitCents === null ? t('summary.setLimit') : t('summary.editLimit')}
              onPress={() => { setValue(inputMoney(household.monthlyLimitCents)); setEditing(true); setFeedback(''); }} />
          ) : null}
        />
      ) : null}
      {admin && editing ? (
        <View style={ui.stack}>
          <Field label={t('summary.limitField', { currency: household.currency })} value={value} onChangeText={setValue}
            keyboardType="decimal-pad" help={t('summary.limitHelp')} error={fields.get('monthlyLimitCents')} autoFocus />
          <Message kind="error" text={error} />
          <View style={ui.row}>
            <Button compact label={busy ? t('summary.saving') : t('summary.saveLimit')} busy={busy} onPress={save} />
            <Button compact kind="secondary" label={t('summary.cancel')} disabled={busy} onPress={closeLimit} />
          </View>
        </View>
      ) : null}
      <Message text={feedback} />
      {monthReady && scope && filter === 'all' ? (
        <View style={[ui.row, { gap: 8 }]}>
          <ProBadge />
          <Txt tone="muted" size={13}>{t('pro.monthLine')}{' '}
            <Txt weight="semibold" size={13}>{approxMoney(scope.professional.expenseCents, month.currency, approx.expense)}</Txt>
            <Txt tone="muted" size={12}>{` ${t('pro.noLimit')}`}</Txt>
          </Txt>
        </View>
      ) : null}
      {monthReady ? (
        <View style={[styles.income, { borderTopColor: colors.tintBorder }]}>
          <View style={styles.metric}>
            <Txt tone="muted" size={12}>{t('summary.incomeLine')}</Txt>
            <Txt weight="semibold" size={15}>{approxMoney(figures.incomeCents, month.currency, approx.income)}</Txt>
          </View>
          {/* Reste après charges : revenus du mois moins ses dépenses récurrentes ; négatif, il est écrit. */}
          <View style={styles.metric}>
            <Txt tone="muted" size={12}>{t('summary.remainder')}</Txt>
            <Txt weight="semibold" size={15} style={remainder.state === 'negative' ? { color: colors.error } : undefined}>
              {approxMoney(remainder.cents, month.currency, approx.remainder)}
            </Txt>
            {remainder.state === 'negative' ? <Txt tone="error" size={12}>{t('summary.remainderNegative')}</Txt> : null}
          </View>
        </View>
      ) : null}
      {monthReady && month.approximate && month.rateDate ? (
        <Txt tone="muted" size={11}>{t('summary.rateNote', { date: dateLabel(month.rateDate), currency: month.currency })}</Txt>
      ) : null}
      {monthReady && month.missingRates ? <Message kind="alert" text={t('summary.missingRates')} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 12, gap: 8 },
  income: { flexDirection: 'row', borderTopWidth: 1, paddingTop: 8, gap: 12 },
  metric: { flex: 1, gap: 1 },
  thisMonth: { alignSelf: 'center' },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  monthTitle: { flex: 1, textAlign: 'center', textTransform: 'capitalize', letterSpacing: -0.3 },
});
