// Formulaire d'abonnement, mêmes règles que le web : création, modification (nom, catégorie,
// moyen de paiement, fin), changement de prix ou de périodicité à une date, correction d'un ancien prix.
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import { localTodayIso } from '../date-utils';
import { AmountField, DateField, PeriodField, isDate } from '../fields';
import { ProviderMark } from '../ProviderMark';
import { SelectField } from '../SelectField';
import {
  apiMessage, categoryAfterSuggestion, detectProvider, getFieldErrors, inputMoney, parseCents,
  suggestedCategoryId, t,
  type Commitment, type Currencies, type FieldErrors, type Reference, type Revision, type Schedule,
} from '../shared';
import { m } from '../texts';
import { useTheme } from '../theme';
import { Button, Check, Field, Message, Sheet, Txt, styles as ui } from '../ui';

export type FormMode = 'create' | 'edit' | 'revision' | 'correction';

export function CommitmentForm({ mode, commitment, revision, categories, methods, onReference, onClose, onSaved }: {
  mode: FormMode;
  commitment: Commitment | null;
  revision: Revision | null;
  categories: Reference[];
  methods: Reference[];
  onReference: (kind: 'categories' | 'payment-methods', reference: Reference) => void;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const { api, overview, reload, server, session } = useApp();
  const { colors } = useTheme();
  const today = overview?.today ?? localTodayIso();
  const householdCurrency = overview?.household.currency ?? 'EUR';
  const schedule = revision?.schedule ?? commitment?.schedule;
  const firstRevision = !!revision && commitment?.revisions[0]?.id === revision.id;

  const [name, setName] = useState(commitment?.name ?? '');
  const [price, setPrice] = useState(inputMoney(revision?.amountCents ?? commitment?.nextOccurrence?.amountCents ?? null));
  const [currency, setCurrency] = useState(commitment?.currency ?? householdCurrency);
  const [currencies, setCurrencies] = useState<Currencies | null>(null);
  const [unit, setUnit] = useState<Schedule['cycleUnit']>(schedule?.cycleUnit ?? 'month');
  const [interval, setInterval] = useState(schedule?.cycleInterval ?? 1);
  const [anchor, setAnchor] = useState(revision?.schedule?.anchorDate ?? today);
  const [effective, setEffective] = useState(revision?.effectiveFrom ?? today);
  const [changeSchedule, setChangeSchedule] = useState(!!revision?.schedule);
  const [categoryId, setCategoryId] = useState(commitment?.categoryId ?? '');
  const [categoryChosen, setCategoryChosen] = useState(mode !== 'create' || !!commitment?.categoryId);
  const [methodId, setMethodId] = useState(commitment?.paymentMethodId ?? '');
  const [endDate, setEndDate] = useState(commitment?.endDate ?? '');
  // Pro/perso (#105) : seulement si le foyer a activé l'option ; perso par défaut.
  const proEnabled = overview?.household.proEnabled ?? false;
  const [professional, setProfessional] = useState(commitment?.professional ?? false);
  const [iconVersion, setIconVersion] = useState<string | null>(commitment?.iconVersion ?? null);
  const [iconQuery, setIconQuery] = useState('');
  const [iconResults, setIconResults] = useState<{ name: string }[]>([]);
  const [iconSearchError, setIconSearchError] = useState('');
  const [iconBusy, setIconBusy] = useState(false);
  const [iconFeedback, setIconFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<FieldErrors>(new Map());

  const detected = detectProvider(name);

  useEffect(() => {
    if (mode !== 'create') return;
    const suggested = suggestedCategoryId(detected, categories);
    setCategoryId((current) => categoryAfterSuggestion(current, categoryChosen, suggested));
  }, [categories, categoryChosen, detected, mode]);

  useEffect(() => {
    if (mode === 'create') void api.currencies().then(setCurrencies, () => setCurrencies(null));
  }, [api, mode]);

  useEffect(() => {
    const query = iconQuery.trim();
    if (mode !== 'edit' || !server.iconLibrary || query.length < 2) {
      setIconResults([]);
      setIconSearchError('');
      return;
    }
    let cancelled = false;
    setIconSearchError('');
    const timer = setTimeout(() => {
      void api.searchIcons(query).then(
        (res) => {
          if (!cancelled) {
            setIconSearchError('');
            setIconResults(res.results.slice(0, 12));
          }
        },
        (cause) => {
          if (!cancelled) {
            setIconResults([]);
            setIconSearchError(apiMessage(cause, t('app.refreshFailed')));
          }
        },
      );
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [api, iconQuery, mode, server.iconLibrary]);

  async function pickLibraryIcon(iconName: string) {
    if (!commitment || iconBusy) return;
    setIconBusy(true);
    setError('');
    setIconFeedback('');
    try {
      const updated = await api.setIconFromLibrary(commitment.id, iconName);
      setIconVersion(updated.iconVersion ?? null);
      setIconFeedback(m('icons.updated'));
      void reload();
    } catch (cause) {
      setError(apiMessage(cause, t('sub.saveFailed')));
    } finally {
      setIconBusy(false);
    }
  }

  async function clearSavedIcon() {
    if (!commitment || iconBusy) return;
    setIconBusy(true);
    setError('');
    setIconFeedback('');
    try {
      await api.deleteIcon(commitment.id);
      setIconVersion(null);
      setIconFeedback(m('icons.removed'));
      void reload();
    } catch (cause) {
      setError(apiMessage(cause, t('sub.saveFailed')));
    } finally {
      setIconBusy(false);
    }
  }

  const entryForm = mode === 'create' || mode === 'edit';
  const priceForm = mode !== 'edit';
  const scheduleForm = mode === 'create' || changeSchedule;
  /** Le chemin d'une erreur de champ : « billing.x » à la création, « x » sinon. */
  const field = (path: string, fallback = path) => {
    const full = mode === 'create' ? `billing.${path}` : path;
    return fields.get(full) ?? fields.get(fallback);
  };

  async function createReference(kind: 'categories' | 'payment-methods', label: string) {
    try {
      const reference = await api.addReference(kind, label);
      onReference(kind, reference);
      return { value: reference.id, label: reference.name };
    } catch (cause) {
      throw new Error(apiMessage(cause, t('chips.addFailed')), { cause });
    }
  }

  async function save() {
    if (busy) return;
    setError('');
    setFields(new Map());
    if (entryForm && !name.trim()) {
      setError(t('sub.nameRequired'));
      return;
    }
    const entry = {
      name: name.trim(), endDate: endDate || null, categoryId: categoryId || null, paymentMethodId: methodId || null,
      ...(proEnabled ? { professional } : {}),
    };
    const amountCents = parseCents(price);
    if (priceForm && amountCents === null) {
      setError(t('sub.invalidPrice'));
      return;
    }
    if ((scheduleForm && priceForm && !isDate(anchor)) || (!entryForm && !isDate(effective))) {
      setError(t('error.422'));
      return;
    }
    const nextSchedule: Schedule = { cycleUnit: unit, cycleInterval: interval, anchorDate: anchor };
    setBusy(true);
    try {
      if (mode === 'edit' && commitment) {
        await api.updateCommitment(commitment.id, entry);
        await onSaved(t('sub.edited'));
      } else if ((mode === 'revision' || mode === 'correction') && commitment) {
        const input = { effectiveFrom: effective, amountCents: amountCents ?? 0, ...(changeSchedule ? { schedule: nextSchedule } : {}) };
        if (revision) {
          await api.replaceRevision(commitment.id, revision.id, input);
          await onSaved(t('sub.revisionCorrected'));
        } else {
          await api.addRevision(commitment.id, input);
          await onSaved(t('sub.revisionSaved'));
        }
      } else {
        await api.addCommitment({
          ...entry,
          ...(currency && currency !== householdCurrency ? { currency } : {}),
          billing: { amountCents: amountCents ?? 0, schedule: nextSchedule },
        });
        await onSaved(t('sub.added'));
      }
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('sub.saveFailed')));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'create' ? t('sub.form.create') : mode === 'edit' ? t('sub.form.edit')
    : mode === 'correction' ? t('sub.form.correction') : t('sub.form.revision');

  return (
    <Sheet visible title={title} subtitle={commitment?.name} onClose={onClose}>
      {entryForm ? (
        <View style={ui.stack}>
          <View style={[ui.row, { alignItems: 'flex-end', flexWrap: 'nowrap' }]}>
            <ProviderMark name={name || commitment?.name || '?'} commitmentId={commitment?.id} iconVersion={iconVersion} size={44} />
            <Field label={t('sub.name')} value={name} onChangeText={setName} maxLength={100} error={fields.get('name')}
              autoFocus={mode === 'create'} style={ui.grow} />
          </View>
          {detected && !iconVersion ? (
            <Txt tone="muted" size={13}>{m('icons.detected', { name: detected.provider.name })}</Txt>
          ) : null}
        </View>
      ) : null}
      {priceForm ? (
        <AmountField label={t('sub.price')} value={price} onChange={setPrice} currency={currency}
          onCurrency={setCurrency} currencies={currencies} fixed={mode !== 'create'}
          error={[...(field('amountCents') ?? []), ...(fields.get('currency') ?? [])]} />
      ) : null}
      {mode === 'revision' || mode === 'correction' ? (
        <>
          <DateField label={t('sub.changeDate')} value={effective} onChange={setEffective} today={today} error={fields.get('effectiveFrom')} />
          <Check label={mode === 'correction' ? t('sub.correctionSchedule') : t('sub.alsoSchedule')}
            value={changeSchedule} onChange={setChangeSchedule} disabled={firstRevision} />
          {fields.get('schedule')?.map((message) => <Txt key={message} tone="error" size={13}>{message}</Txt>)}
        </>
      ) : null}
      {scheduleForm ? (
        <>
          <PeriodField unit={unit} interval={interval} onChange={(u, i) => { setUnit(u); setInterval(i); }}
            error={[...(field('schedule.cycleInterval') ?? []), ...(field('schedule.cycleUnit') ?? [])]} />
          <DateField label={t('sub.firstCharge')} value={anchor} onChange={setAnchor} today={today}
            error={field('schedule.anchorDate', 'anchorDate')} />
        </>
      ) : null}
      {entryForm ? (
        <>
          <SelectField legend={t('sub.category')} noneLabel={t('sub.categoryNone')} value={categoryId}
            onChange={(value) => { setCategoryChosen(true); setCategoryId(value); }}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            onCreate={(label) => createReference('categories', label)} error={fields.get('categoryId')} />
          <SelectField legend={t('sub.paymentMethod')} noneLabel={t('sub.paymentNone')} value={methodId} onChange={setMethodId}
            options={methods.map((p) => ({ value: p.id, label: p.name }))}
            onCreate={(label) => createReference('payment-methods', label)} error={fields.get('paymentMethodId')} />
          {proEnabled ? <Check label={t('pro.commitmentField')} value={professional} onChange={setProfessional} /> : null}
          <DateField label={t('sub.endDate')} value={endDate} onChange={setEndDate} optional today={today} error={fields.get('endDate')} />
          {mode === 'edit' && commitment && server.iconLibrary ? (
            <View style={ui.stack}>
              <Field label={m('icons.libraryTitle')} value={iconQuery} onChangeText={setIconQuery}
                placeholder={m('icons.librarySearch')} autoCapitalize="none" autoCorrect={false} editable={!iconBusy} />
              {iconSearchError ? (
                <Message kind="error" text={iconSearchError} />
              ) : iconResults.length > 0 ? (
                <View style={styles.iconGrid}>
                  {iconResults.map((item) => (
                    <Pressable key={item.name} accessibilityRole="button" accessibilityLabel={item.name}
                      disabled={iconBusy} onPress={() => void pickLibraryIcon(item.name)}
                      style={[styles.iconTile, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                      <Image
                        source={{ uri: api.iconPreview(item.name), headers: { Authorization: `Bearer ${session.token}` } }}
                        style={styles.iconPreview} accessibilityIgnoresInvertColors
                      />
                    </Pressable>
                  ))}
                </View>
              ) : iconQuery.trim().length >= 2 ? (
                <Txt tone="muted" size={13}>{m('icons.libraryNone')}</Txt>
              ) : null}
              {iconVersion ? (
                <Button compact kind="secondary" label={m('icons.remove')} disabled={iconBusy} onPress={() => void clearSavedIcon()} />
              ) : null}
              <Message text={iconFeedback} />
            </View>
          ) : null}
        </>
      ) : null}
      <Message kind="error" text={error} />
      <View style={ui.row}>
        <Button label={busy ? t('common.saving') : mode === 'revision' || mode === 'correction' ? t('sub.saveChange') : t('sub.save')}
          busy={busy} onPress={save} style={ui.grow} />
        <Button kind="secondary" label={t('common.cancel')} onPress={onClose} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  iconTile: { width: 44, height: 44, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconPreview: { width: 28, height: 28 },
});
