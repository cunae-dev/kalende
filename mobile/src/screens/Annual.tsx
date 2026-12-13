// Bilan de l'année (Annual.svelte du web, #16) : totaux, barres par mois, dépenses par catégorie.
// Les montants viennent tels quels de GET /stats/annual ; l'échelle est celle du web (chart.ts).
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import { localTodayIso } from '../date-utils';
import { createLatestRequest } from '../latest-request';
import {
  apiMessage, approxMoney, barPercent, dateLabel, effectiveScope, formatMoney, niceScale, t,
  type AnnualStats, type ScopeFilter,
} from '../shared';
import { useTheme } from '../theme';
import { Button, Card, Heading, Message, Txt, styles as ui } from '../ui';
import { ScopeFilterControl } from './ScopeFilter';

export function Annual() {
  const { api, overview, scopeFilter } = useApp();
  const { colors } = useTheme();
  const proEnabled = overview?.household.proEnabled ?? false;
  const filter = effectiveScope(scopeFilter, proEnabled);
  const currentYear = Number((overview?.today ?? localTodayIso()).slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const [stats, setStats] = useState<AnnualStats | null>(null);
  const [names, setNames] = useState(new Map<string, string>());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [numbers, setNumbers] = useState(false);
  const [requests] = useState(createLatestRequest);

  const load = useCallback(async (target: number, scope: ScopeFilter, pullToRefresh = false) => {
    const isCurrent = requests.start();
    if (!pullToRefresh) setStats(null);
    setLoading(true);
    setRefreshing(pullToRefresh);
    setError('');
    try {
      const [answer, categories] = await Promise.all([
        api.annual(target, scope === 'all' ? undefined : scope),
        api.references('categories'),
      ]);
      if (!isCurrent()) return;
      setStats(answer);
      setNames(new Map(categories.map(({ id, name }) => [id, name])));
    } catch (cause) {
      if (isCurrent()) setError(apiMessage(cause, t('annual.loadFailed')));
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, requests]);

  useEffect(() => {
    void load(year, filter);
    return requests.invalidate;
  }, [filter, load, requests, year]);

  const money = (cents: number) => (stats ? formatMoney(cents, stats.currency) : '');
  const scale = stats ? niceScale(Math.max(0, ...stats.byMonth.flatMap((m) => [m.expenseCents, m.incomeCents]))) : null;
  const categoryTop = stats?.byCategory.reduce((max, c) => Math.max(max, c.expenseCents), 0) ?? 0;
  const estimate = !!stats && stats.year >= Number(stats.computedOn.slice(0, 4));
  const categoryName = (id: string | null) => (id ? names.get(id) ?? t('annual.unknownCategory') : t('annual.noCategory'));

  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(year, filter, true)} />}>
      <Heading level={2}>{t('annual.title', { year })}</Heading>
      <View style={ui.row} accessibilityLabel={t('annual.yearNav')}>
        <Button compact kind="secondary" label={`‹ ${year - 1}`} onPress={() => setYear(year - 1)} />
        {year !== currentYear ? <Button compact kind="secondary" label={t('annual.thisYear')} onPress={() => setYear(currentYear)} /> : null}
        <Button compact kind="secondary" label={`${year + 1} ›`} onPress={() => setYear(year + 1)} />
      </View>
      <ScopeFilterControl />
      {error ? (
        <View style={ui.stack}>
          <Message kind="error" text={error} />
          <Button compact kind="secondary" label={t('app.retry')} onPress={() => load(year, filter)} />
        </View>
      ) : loading && !refreshing ? <Txt tone="muted">{t('annual.loading')}</Txt> : null}
      {stats ? (
        <>
          <View style={styles.totals}>
            <Card style={ui.grow}>
              <Txt tone="muted" weight="semibold" size={13}>{t('annual.expenses')}</Txt>
              <Txt weight="light" size={24} numberOfLines={1} adjustsFontSizeToFit>{approxMoney(stats.expenseCents, stats.currency, stats.expenseApproximate)}</Txt>
              <Txt tone="muted" size={13}>{t('annual.previous', { year: stats.previousYear.year, amount: money(stats.previousYear.expenseCents) })}</Txt>
              {stats.byScope && filter === 'all' ? <Txt tone="muted" size={13}>{t('pro.split', { personal: money(stats.byScope.personal.expenseCents), professional: money(stats.byScope.professional.expenseCents) })}</Txt> : null}
            </Card>
            <Card style={ui.grow}>
              <Txt tone="muted" weight="semibold" size={13}>{t('annual.incomes')}</Txt>
              <Txt weight="light" size={24} numberOfLines={1} adjustsFontSizeToFit>{approxMoney(stats.incomeCents, stats.currency, stats.incomeApproximate)}</Txt>
              <Txt tone="muted" size={13}>{t('annual.previous', { year: stats.previousYear.year, amount: money(stats.previousYear.incomeCents) })}</Txt>
              {stats.byScope && filter === 'all' ? <Txt tone="muted" size={13}>{t('pro.split', { personal: money(stats.byScope.personal.incomeCents), professional: money(stats.byScope.professional.incomeCents) })}</Txt> : null}
            </Card>
          </View>
          {estimate ? <Txt tone="muted" size={13}>{t('annual.estimate', { date: dateLabel(stats.computedOn) })}</Txt> : null}
          {stats.approximate && stats.rateDate
            ? <Txt tone="muted" size={13}>{t('summary.rateNote', { date: dateLabel(stats.rateDate), currency: stats.currency })}</Txt> : null}
          {stats.missingRates ? <Message kind="alert" text={t('summary.missingRates')} /> : null}

          <Card>
            <Heading level={3}>{t('annual.byMonth')}</Heading>
            <View style={ui.row}>
              <View style={[styles.key, { backgroundColor: colors.primary }]} /><Txt size={13}>{t('annual.expenses')}</Txt>
              <View style={[styles.key, { backgroundColor: colors.chartIncome }]} /><Txt size={13}>{t('annual.incomes')}</Txt>
            </View>
            {scale && scale.top > 0 ? (
              <View style={styles.chart} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {stats.byMonth.map((m) => (
                  <View key={m.month} style={styles.month}>
                    <View style={styles.bars}>
                      <View style={[styles.bar, { height: `${barPercent(m.expenseCents, scale.top)}%`, backgroundColor: colors.primary }]} />
                      <View style={[styles.bar, { height: `${barPercent(m.incomeCents, scale.top)}%`, backgroundColor: colors.chartIncome }]} />
                    </View>
                    <Txt tone="muted" size={11}>{dateLabel(`${m.month}-01`, { month: 'narrow' })}</Txt>
                  </View>
                ))}
              </View>
            ) : <Txt tone="muted">{t('annual.empty')}</Txt>}
            {scale && scale.top > 0 ? <Txt tone="muted" size={12}>{`0 – ${money(scale.top)}`}</Txt> : null}
            <Button compact kind="text" label={t('annual.showNumbers')} onPress={() => setNumbers(!numbers)} />
            {numbers ? stats.byMonth.map((m) => (
              <View key={m.month} style={[styles.tableRow, { borderTopColor: colors.border }]}>
                <Txt size={13} style={[ui.grow, { textTransform: 'capitalize' }]}>{dateLabel(`${m.month}-01`, { month: 'long' })}</Txt>
                <Txt size={13} style={styles.cell}>{money(m.expenseCents)}</Txt>
                <Txt size={13} style={styles.cell}>{money(m.incomeCents)}</Txt>
              </View>
            )) : null}
          </Card>

          <Card>
            <Heading level={3}>{t('annual.byCategory')}</Heading>
            {stats.byCategory.length ? stats.byCategory.map((c) => (
              <View key={c.categoryId ?? 'none'} style={{ gap: 4 }}>
                <View style={[ui.row, { justifyContent: 'space-between' }]}>
                  <Txt size={14}>{categoryName(c.categoryId)}</Txt>
                  <Txt size={14} weight="semibold">{money(c.expenseCents)}</Txt>
                </View>
                <View style={[styles.track, { backgroundColor: colors.tint }]}>
                  <View style={[styles.fill, { width: `${barPercent(c.expenseCents, categoryTop)}%`, backgroundColor: colors.primary }]} />
                </View>
              </View>
            )) : <Txt tone="muted">{t('annual.empty')}</Txt>}
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 32 },
  totals: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  key: { width: 12, height: 12, borderRadius: 3 },
  chart: { flexDirection: 'row', height: 150, alignItems: 'flex-end', gap: 3 },
  month: { flex: 1, alignItems: 'center', gap: 3, height: '100%' },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 1, width: '100%', justifyContent: 'center' },
  bar: { width: '42%', borderTopLeftRadius: 2, borderTopRightRadius: 2, minHeight: 0 },
  tableRow: { flexDirection: 'row', gap: 8, borderTopWidth: 1, paddingVertical: 4 },
  cell: { width: 92, textAlign: 'right' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
});
