// Calendrier du foyer (Calendar.svelte du web) : totaux du mois, navigation sous le bandeau (#94),
// grille des jours avec pastille du nombre d'échéances, détail du jour choisi.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import { localTodayIso } from '../date-utils';
import { createLatestRequest } from '../latest-request';
import {
  apiMessage, approxMoney, dateLabel, formatMoney, intlLocale, monthApprox, monthView, shiftMonth, t, tp, type MonthTotal, type Occurrence,
} from '../shared';
import { useTheme } from '../theme';
import { Button, Card, Heading, Message, Txt, styles as ui } from '../ui';

export function CalendarScreen() {
  const { api, overview } = useApp();
  const { colors } = useTheme();
  const today = overview?.today ?? localTodayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [total, setTotal] = useState<MonthTotal | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [requests] = useState(createLatestRequest);
  const view = useMemo(() => monthView(month), [month]);
  const language = intlLocale();
  const weekdays = useMemo(() => {
    const short = new Intl.DateTimeFormat(language, { weekday: 'narrow', timeZone: 'UTC' });
    const full = new Intl.DateTimeFormat(language, { weekday: 'long', timeZone: 'UTC' });
    return Array.from({ length: 7 }, (_, index) => {
      const day = Date.UTC(2024, 0, index + 1);
      return [short.format(day), full.format(day)];
    });
  }, [language]);

  const load = useCallback(async (next: string, pullToRefresh = false) => {
    const isCurrent = requests.start();
    setMonth(next);
    if (!pullToRefresh) setSelected(next === today.slice(0, 7) ? today : '');
    setLoading(true);
    setRefreshing(pullToRefresh);
    setError('');
    if (!pullToRefresh) {
      setOccurrences([]);
      setTotal(null);
    }
    try {
      const { from, to } = monthView(next);
      const [items, [summary]] = await Promise.all([api.occurrences(from, to), api.month(next)]);
      if (!isCurrent()) return;
      if (!summary) throw new Error('missing month summary');
      setOccurrences(items);
      setTotal(summary);
    } catch (cause) {
      if (isCurrent()) setError(apiMessage(cause, t('cal.loadFailed')));
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, requests, today]);

  useEffect(() => {
    void load(today.slice(0, 7));
    return requests.invalidate;
  }, [load, requests, today]);

  const grouped = useMemo(() => {
    const days: Record<string, Occurrence[]> = {};
    for (const item of occurrences) (days[item.date] ??= []).push(item);
    return days;
  }, [occurrences]);
  const dayItems = selected ? grouped[selected] ?? [] : [];
  const dayExpenses = dayItems.filter((item) => item.direction === 'expense');
  const dayTotal = dayExpenses.reduce((sum, item) => sum + (item.householdAmountCents ?? 0), 0);
  const dayApprox = dayExpenses.some((item) => item.currency !== total?.currency);
  const dayMissing = dayItems.some((item) => item.householdAmountCents === null);

  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(month, true)} />}>
      <Heading level={2}>{t('cal.title')}</Heading>
      {total ? (() => {
        const approx = monthApprox(total);
        return (
          <Card tinted style={styles.totals}>
            <Total label={t('cal.expenses')} value={approxMoney(total.expenseCents, total.currency, approx.expense)} />
            <Total label={t('cal.incomes')} value={approxMoney(total.incomeCents, total.currency, approx.income)} />
            <Total label={t('summary.limit')} value={total.limitCents === null ? t('cal.noLimit') : formatMoney(total.limitCents, total.currency)} />
          </Card>
        );
      })() : null}
      {total?.overLimit ? <Message kind="alert" text={t('summary.overLimit')} /> : null}
      {total?.approximate && total.rateDate
        ? <Txt tone="muted" size={13}>{t('summary.rateNote', { currency: total.currency, date: dateLabel(total.rateDate) })}</Txt> : null}
      {total?.missingRates ? <Message kind="alert" text={t('summary.missingRates')} /> : null}
      <View style={styles.nav}>
        <Button compact kind="secondary" label="‹" accessibilityLabel={t('cal.previous')} onPress={() => load(shiftMonth(month, -1))} />
        <Txt weight="semibold" size={16} accessibilityLiveRegion="polite" style={styles.navTitle}>
          {dateLabel(view.from, { month: 'long', year: 'numeric' })}
        </Txt>
        <Button compact kind="secondary" label="›" accessibilityLabel={t('cal.next')} onPress={() => load(shiftMonth(month, 1))} />
      </View>
      {month !== today.slice(0, 7) ? <Button compact kind="text" label={t('cal.current')} onPress={() => load(today.slice(0, 7))} /> : null}
      {loading ? <Txt tone="muted">{t('cal.loading')}</Txt> : null}
      {error ? (
        <View style={ui.stack}>
          <Message kind="error" text={error} />
          <Button compact kind="secondary" label={t('app.retry')} onPress={() => load(month)} />
        </View>
      ) : null}
      <View accessibilityLabel={t('cal.days')}>
        <View style={styles.week}>
          {weekdays.map(([short, full]) => (
            <Txt key={full} tone="muted" size={12} weight="semibold" accessibilityLabel={full} style={styles.head}>{short}</Txt>
          ))}
        </View>
        {view.weeks.map((week, row) => (
          <View key={row} style={styles.week}>
            {week.map((day, column) => {
              if (!day) return <View key={column} style={styles.cell} />;
              const count = grouped[day]?.length ?? 0;
              const isSelected = selected === day;
              return (
                <Pressable key={column} accessibilityRole="button" accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={tp('cal.dayLabel.one', 'cal.dayLabel.other', count, { date: dateLabel(day, { dateStyle: 'full' }) })}
                  onPress={() => setSelected(isSelected ? '' : day)}
                  style={[styles.cell, styles.day, {
                    borderColor: day === today ? colors.accent : colors.border,
                    borderWidth: day === today ? 2 : 1,
                    backgroundColor: isSelected ? colors.primary : colors.surface,
                  }]}>
                  <Txt weight="semibold" style={{ color: isSelected ? colors.onPrimary : colors.text }}>{Number(day.slice(-2))}</Txt>
                  {count ? (
                    <View style={[styles.count, { backgroundColor: isSelected ? colors.onPrimary : colors.tint }]}>
                      <Txt size={10.5} weight="bold" style={{ color: isSelected ? colors.primary : colors.accent, lineHeight: 15 }}>{count}</Txt>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <Card>
        {selected ? (
          <>
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Heading level={3} style={{ textTransform: 'capitalize' }}>
                {dateLabel(selected, { weekday: 'long', day: 'numeric', month: 'long' })}
              </Heading>
              <Button compact kind="text" label={t('common.close')} accessibilityLabel={t('cal.closeDay')} onPress={() => setSelected('')} />
            </View>
            {dayItems.length ? dayItems.map((item) => (
              <View key={`${item.entryId}-${item.date}`} style={[styles.dayItem, { borderTopColor: colors.border }]}>
                <View style={ui.grow}>
                  <Txt>{item.name}</Txt>
                  <Txt tone="muted" size={12}>{item.direction === 'expense' ? t('cal.expense') : t('cal.income')}</Txt>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt weight="semibold">{formatMoney(item.amountCents, item.currency)}</Txt>
                  {total && item.currency !== total.currency ? (
                    <Txt tone="muted" size={12}>
                      {item.householdAmountCents === null ? t('cal.noRate') : approxMoney(item.householdAmountCents, total.currency, true)}
                    </Txt>
                  ) : null}
                </View>
              </View>
            )) : !loading && !error ? <Txt tone="muted">{t('cal.dayEmpty')}</Txt> : null}
            {dayExpenses.length > 1 && dayTotal && total ? (
              <Txt>{t('cal.dayTotal')} <Txt weight="semibold">{approxMoney(dayTotal, total.currency, dayApprox)}</Txt></Txt>
            ) : null}
            {dayMissing ? <Txt tone="muted" size={13}>{t('cal.dayMissing')}</Txt> : null}
          </>
        ) : <Txt tone="muted">{t('cal.choose')}</Txt>}
      </Card>
    </ScrollView>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.total}>
      <Txt tone="muted" size={12} weight="semibold">{label}</Txt>
      <Txt weight="semibold" size={15}>{value}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 32 },
  totals: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  total: { minWidth: '30%', flexGrow: 1, gap: 2 },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navTitle: { flex: 1, textAlign: 'center', textTransform: 'capitalize' },
  week: { flexDirection: 'row', gap: 3, marginBottom: 3 },
  head: { flex: 1, textAlign: 'center' },
  cell: { flex: 1, minHeight: 46 },
  day: { borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 2 },
  count: { minWidth: 17, borderRadius: 9, paddingHorizontal: 3, alignItems: 'center' },
  dayItem: { flexDirection: 'row', gap: 10, borderTopWidth: 1, paddingTop: 8 },
});
