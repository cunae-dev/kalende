import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { approxMoney, formatMoney, limitedExpense, monthApprox, monthFigures, t, type MonthTotal, type ScopeFilter } from '../shared';
import { useTheme } from '../theme';
import { Txt } from '../ui';

export function MonthGauge({ month, loading, filter = 'all', action }: {
  month: MonthTotal;
  loading: boolean;
  filter?: ScopeFilter;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  const [gaugeWidth, setGaugeWidth] = useState(0);
  const figures = monthFigures(month, filter);
  const approx = monthApprox(month);
  const proOnly = filter === 'professional' && !!month.byScope;
  const gaugeExpense = proOnly ? figures.expenseCents : limitedExpense(month);
  const limit = month.limitCents;
  // Une limite à zéro ne divise pas : elle est simplement atteinte.
  const percent = limit === null ? 0 : limit <= 0 ? (gaugeExpense > 0 ? 100 : 0)
    : Math.min(Math.round((gaugeExpense / limit) * 100), 100);
  const limitLabel = limit === null ? '' : formatMoney(limit, month.currency);
  const state = month.overLimit ? t('summary.overLimitShort') : t('summary.underLimit');
  return (
    <View style={{ gap: 6, opacity: loading ? 0.55 : 1 }}>
      <View style={styles.labelRow}>
        <Txt tone="muted" weight="semibold" size={13}>
          {proOnly ? t('pro.monthLine') : month.byScope ? t('pro.personalExpense') : t('summary.expense')}
        </Txt>
        {action}
      </View>
      <View style={styles.valueRow}>
        <Txt accessibilityRole="text" style={styles.amount}>
          <Txt weight="light" size={24} style={{ letterSpacing: -0.5, lineHeight: 28 }}>
            {approxMoney(gaugeExpense, month.currency, approx.expense)}
          </Txt>
          {limit !== null && !proOnly ? <Txt tone="muted" weight="medium" size={14}>{'  '}{t('summary.outOf', { limit: limitLabel })}</Txt> : null}
        </Txt>
        {!proOnly && limit !== null ? (
          <View accessibilityRole={month.overLimit ? 'alert' : undefined} style={[styles.badge, month.overLimit
            ? { borderColor: colors.alertBorder, backgroundColor: colors.alertBg }
            : { borderColor: colors.tintBorder, backgroundColor: colors.surface }]}>
            <Txt weight="semibold" size={12} style={{ color: month.overLimit ? colors.alertText : colors.text }}>
              {month.overLimit ? '⚠' : '✓'} {state}
            </Txt>
          </View>
        ) : null}
      </View>
      {proOnly ? <Txt tone="muted" size={13}>{t('scope.proNoLimit')}</Txt> : limit === null ? <Txt tone="muted" size={13}>{t('summary.noLimit')}</Txt> : (
        <View onLayout={(event) => setGaugeWidth(event.nativeEvent.layout.width)} accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: limit, now: Math.min(gaugeExpense, limit), text: `${t('summary.outOf', { limit: limitLabel })} — ${state}` }}
          style={[styles.gauge, { borderColor: colors.tintBorder, backgroundColor: colors.surface }]}>
          {/* Dépassement : bandes, pas seulement une autre couleur (comme les hachures du web). */}
          <View style={[styles.fill, { width: `${percent}%`, backgroundColor: month.overLimit ? colors.alertBorder : colors.primary }]}>
            {month.overLimit ? Array.from({ length: Math.ceil(gaugeWidth / 14) + 1 }, (_, i) => (
              <View key={i} style={[styles.stripe, { left: i * 14, backgroundColor: colors.alertText }]} />
            )) : null}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  valueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  amount: { flexShrink: 1 },
  gauge: { height: 8, borderWidth: 1, borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 6, overflow: 'hidden' },
  stripe: { position: 'absolute', top: -6, width: 6, height: 24, transform: [{ rotate: '45deg' }] },
  badge: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 1 },
});
