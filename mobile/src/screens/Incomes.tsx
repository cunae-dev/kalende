// Revenus du foyer (Incomes.svelte du web) : liste filtrable par bénéficiaire, ajout,
// modification, suppression par un admin.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import { AmountField, DateField, PeriodField, isDate } from '../fields';
import { beneficiaryFilters, beneficiaryKey, filterIncomes, resolveIncomeFilter } from '../incomes-filter.ts';
import { createIncomesReader, withIncome } from '../incomes-reads';
import {
  apiMessage, dateLabel, formatMoney, getFieldErrors, locale, parseCents, scheduleLabel, t,
  type Currencies, type FieldErrors, type Income, type IncomeUpdate, type Reference, type Schedule, type UserSummary,
} from '../shared';
import { useTheme } from '../theme';
import { Button, Check, Chips, Field, Heading, Message, ProBadge, Sheet, Txt, styles as ui } from '../ui';

export function Incomes() {
  const { api, admin, session, overview, reload } = useApp();
  const { colors } = useTheme();
  const proEnabled = overview?.household.proEnabled ?? false;
  const [incomes, setIncomes] = useState<Income[]>([]);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [types, setTypes] = useState<Reference[]>([]);
  const [currencies, setCurrencies] = useState<Currencies | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState<{ income: Income | null } | null>(null);
  const [deleting, setDeleting] = useState<Income | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reader] = useState(() => createIncomesReader({
    onStart: () => setLoadError(''),
    onIncomes: setIncomes,
    onReferences: (references) => {
      setUsers(references.users);
      setTypes(references.types);
      setCurrencies(references.currencies);
    },
    onError: (cause) => setLoadError(apiMessage(cause, t('inc.loadFailed'))),
    onEnd: () => setLoading(false),
  }));

  useEffect(() => {
    void reader.open(api);
    return reader.close;
  }, [api, reader]);

  const refresh = () => reader.refresh(api, reload);

  const beneficiary = useCallback((income: Income) =>
    income.beneficiaryName ?? users.find(({ id }) => id === income.userId)?.displayName ?? t('inc.account'), [users]);
  const lang = locale();
  const filters = useMemo(
    () => beneficiaryFilters(
      incomes,
      (income) => (income.userId ? beneficiary(income) : t('inc.noAccountName', { name: beneficiary(income) })),
      lang,
    ),
    [incomes, beneficiary, lang],
  );
  const activeFilter = resolveIncomeFilter(filter, filters);
  const visible = useMemo(() => filterIncomes(incomes, activeFilter), [incomes, activeFilter]);

  useEffect(() => {
    if (filter && !activeFilter) setFilter('');
  }, [filter, activeFilter]);

  async function remove() {
    if (!deleting || busy || !admin) return;
    setBusy(true);
    setDeleteError('');
    try {
      await api.deleteIncome(deleting.id);
    } catch (cause) {
      setDeleteError(apiMessage(cause, t('inc.deleteFailed')));
      setBusy(false);
      return;
    }
    // Supprimé : la relecture a son propre message d'erreur.
    setDeleting(null);
    setIncomes((list) => list.filter(({ id }) => id !== deleting.id));
    setFeedback(t('inc.deleted'));
    await reader.afterChange(api, reload).finally(() => setBusy(false));
  }

  return (
    <ScrollView contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh().finally(() => setRefreshing(false)); }} />}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Heading level={2}>{t('inc.title')}</Heading>
        <Button compact label={t('inc.add')} disabled={loading || !!loadError}
          onPress={() => { setFeedback(''); setForm({ income: null }); }} />
      </View>
      {loading ? <Txt tone="muted">{t('inc.loading')}</Txt> : null}
      {loadError ? (
        <View style={ui.stack}>
          <Message kind="error" text={loadError} />
          <Button compact kind="secondary" label={t('app.retry')} onPress={refresh} />
        </View>
      ) : null}
      <Message text={feedback} />
      {incomes.length > 1 && filters.length > 1 ? (
        <Chips legend={t('inc.filter')} value={activeFilter} onChange={setFilter} noneLabel={t('inc.filterAll')}
          options={filters.map(([value, label]) => ({ value, label }))} />
      ) : null}
      {!loading && !loadError && incomes.length === 0 ? <Txt tone="muted">{t('inc.empty')}</Txt> : null}
      <View style={visible.length ? { borderTopWidth: 1, borderTopColor: colors.border } : undefined}>
        {visible.map((income) => (
          <View key={income.id} style={[styles.item, { borderBottomColor: colors.border },
            proEnabled && income.professional && { borderLeftWidth: 3, borderLeftColor: colors.pro, paddingLeft: 10 }]}>
            <View style={styles.itemHead}>
              <View style={ui.grow}>
                <View style={[ui.row, { gap: 6 }]}>
                  <Txt weight="semibold">{income.name}</Txt>
                  {proEnabled && income.professional ? <ProBadge /> : null}
                </View>
                <Txt tone="muted" size={13}>
                  {income.beneficiaryName ? t('inc.noAccountName', { name: beneficiary(income) }) : beneficiary(income)}
                  {' · '}{types.find(({ id }) => id === income.incomeTypeId)?.name ?? t('inc.type')}
                </Txt>
                {income.endDate ? <Txt tone="muted" size={13}>{t('sub.endsOn', { date: dateLabel(income.endDate) })}</Txt> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {income.nextOccurrence ? <Txt weight="semibold">{formatMoney(income.nextOccurrence.amountCents, income.currency)}</Txt> : null}
                <Txt tone="muted" size={13}>{scheduleLabel(income.schedule)}</Txt>
              </View>
            </View>
            <View style={ui.row}>
              <Button compact kind="secondary" label={t('common.edit')} accessibilityLabel={t('sub.editNamed', { name: income.name })}
                disabled={busy} onPress={() => { setFeedback(''); setForm({ income }); }} />
              {admin ? <Button compact kind="text" label={t('common.delete')} accessibilityLabel={t('inc.deleteNamed', { name: income.name })}
                disabled={busy} onPress={() => { setDeleting(income); setDeleteError(''); }} /> : null}
            </View>
            {deleting?.id === income.id ? (
              <View style={ui.stack}>
                <Txt>{t('inc.deleteConfirm', { name: income.name })}</Txt>
                <Message kind="error" text={deleteError} />
                <View style={ui.row}>
                  <Button compact label={t('common.confirmDelete')} busy={busy} onPress={remove} />
                  <Button compact kind="secondary" label={t('common.cancel')} onPress={() => setDeleting(null)} />
                </View>
              </View>
            ) : null}
          </View>
        ))}
      </View>
      {form ? (
        <IncomeForm income={form.income} users={users} incomes={incomes} types={types} currencies={currencies}
          userId={session.user.id} currency={overview?.household.currency ?? 'EUR'} today={overview?.today ?? ''}
          onType={(type) => setTypes((list) => [...list, type])}
          onClose={() => setForm(null)}
          onSaved={(message, saved) => {
            setForm(null);
            setIncomes((list) => withIncome(list, saved));
            setFeedback(message);
            void reader.afterChange(api, reload);
          }} />
      ) : null}
    </ScrollView>
  );
}

function IncomeForm({ income, users, incomes, types, currencies, userId, currency: householdCurrency, today, onType, onClose, onSaved }: {
  income: Income | null;
  users: UserSummary[];
  incomes: Income[];
  types: Reference[];
  currencies: Currencies | null;
  userId: string;
  currency: string;
  today: string;
  onType: (type: Reference) => void;
  onClose: () => void;
  onSaved: (message: string, saved: Income) => void;
}) {
  const { api, overview } = useApp();
  const [name, setName] = useState(income?.name ?? '');
  const [who, setWho] = useState(income ? beneficiaryKey(income) : `user:${userId}`);
  const [typeId, setTypeId] = useState(income?.incomeTypeId ?? '');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(income?.currency ?? householdCurrency);
  const [unit, setUnit] = useState<Schedule['cycleUnit']>('month');
  const [interval, setInterval] = useState(1);
  const [anchor, setAnchor] = useState(today);
  const [endDate, setEndDate] = useState(income?.endDate ?? '');
  const [newNames, setNewNames] = useState<string[]>([]);
  const proEnabled = overview?.household.proEnabled ?? false;
  const [professional, setProfessional] = useState(income?.professional ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<FieldErrors>(new Map());

  // Bénéficiaire en une liste : membres du foyer, puis prénoms sans compte déjà saisis.
  const options = [
    ...users.map((u) => ({ value: `user:${u.id}`, label: u.displayName })),
    ...[...new Set([...incomes.flatMap((i) => i.beneficiaryName ? [i.beneficiaryName] : []), ...newNames])]
      .map((n) => ({ value: `name:${n}`, label: t('inc.noAccountName', { name: n }) })),
  ];

  async function save() {
    if (busy) return;
    setError('');
    setFields(new Map());
    const input: IncomeUpdate = {
      name: name.trim(), incomeTypeId: typeId, endDate: endDate || null,
      ...(proEnabled ? { professional } : {}),
      ...(who.startsWith('user:') ? { userId: who.slice(5) } : { beneficiaryName: who.slice(5) }),
    };
    setBusy(true);
    let saved: Income;
    try {
      if (income) {
        saved = await api.updateIncome(income.id, input);
      } else {
        const amountCents = parseCents(amount);
        if (amountCents === null) {
          setFields(new Map([['billing.amountCents', [t('inc.invalidAmount')]]]));
          return;
        }
        if (!isDate(anchor)) {
          setError(t('error.422'));
          return;
        }
        saved = await api.addIncome({
          ...input,
          ...(currency && currency !== householdCurrency ? { currency } : {}),
          billing: { amountCents, schedule: { cycleUnit: unit, cycleInterval: interval, anchorDate: anchor } },
        });
      }
    } catch (cause) {
      setError(apiMessage(cause, t('inc.saveFailed')));
      setFields(getFieldErrors(cause));
      return;
    } finally {
      setBusy(false);
    }
    onSaved(income ? t('inc.edited') : t('inc.added'), saved);
  }

  async function createType(label: string) {
    try {
      const reference = await api.addReference('income-types', label);
      onType(reference);
      return { value: reference.id, label: reference.name };
    } catch (cause) {
      throw new Error(apiMessage(cause, t('inc.typeAddFailed')), { cause });
    }
  }

  return (
    <Sheet visible title={income ? t('inc.form.edit') : t('inc.form.create')} subtitle={income?.name} onClose={onClose}>
      <Field label={t('inc.name')} value={name} onChangeText={setName} maxLength={100} error={fields.get('name')} autoFocus={!income} />
      <Chips legend={t('inc.beneficiary')} value={who} onChange={setWho} options={options} addLabel={t('chips.addMasculine')}
        onCreate={async (label) => {
          setNewNames((list) => list.includes(label) ? list : [...list, label]);
          return { value: `name:${label}`, label: t('inc.noAccountName', { name: label }) };
        }}
        error={[...(fields.get('userId') ?? []), ...(fields.get('beneficiaryName') ?? [])]} />
      <Chips legend={t('inc.type')} value={typeId} onChange={setTypeId} addLabel={t('chips.addMasculine')}
        options={types.map((ty) => ({ value: ty.id, label: ty.name }))} onCreate={createType} error={fields.get('incomeTypeId')} />
      {!income ? (
        <>
          <AmountField label={t('inc.amount')} value={amount} onChange={setAmount} currency={currency} onCurrency={setCurrency}
            currencies={currencies} error={[...(fields.get('billing.amountCents') ?? []), ...(fields.get('currency') ?? [])]} />
          <PeriodField unit={unit} interval={interval} onChange={(u, i) => { setUnit(u); setInterval(i); }}
            error={[...(fields.get('billing.schedule.cycleInterval') ?? []), ...(fields.get('billing.schedule.cycleUnit') ?? [])]} />
          <DateField label={t('inc.firstPayment')} value={anchor} onChange={setAnchor} today={today}
            error={fields.get('billing.schedule.anchorDate')} />
        </>
      ) : null}
      {proEnabled ? <Check label={t('pro.incomeField')} value={professional} onChange={setProfessional} /> : null}
      <DateField label={t('sub.endDate')} value={endDate} onChange={setEndDate} optional today={today} error={fields.get('endDate')} />
      <Message kind="error" text={error} />
      <View style={ui.row}>
        <Button label={busy ? t('common.saving') : t('inc.save')} busy={busy} onPress={save} style={ui.grow}
          disabled={!name.trim() || !typeId} />
        <Button kind="secondary" label={t('common.cancel')} onPress={onClose} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16, paddingBottom: 32 },
  item: { borderBottomWidth: 1, paddingVertical: 12, gap: 8 },
  itemHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
});
