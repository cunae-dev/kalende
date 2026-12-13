// Accueil : carte récap du mois (#101, jauge) puis abonnements (liste ou grille, #95), avec
// ajout, modification, changement de prix et historique (Commitments.svelte du web).
import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context';
import { GridIcon, ListIcon } from '../icons';
import { ProviderMark } from '../ProviderMark';
import {
  apiMessage, dateLabel, effectiveScope, formatMoney, inScope, readViewMode,
  revisionActions, saveViewMode, scheduleLabel, t, toggleView,
  type Commitment, type Reference, type Revision, type ViewMode,
} from '../shared';
import { useTheme } from '../theme';
import { Button, Heading, Message, ModalBackdrop, ProBadge, Txt, styles as ui } from '../ui';
import { MonthCard } from './MonthCard';
import { CommitmentForm, type FormMode } from './CommitmentForm';
import { ScopeFilterControl } from './ScopeFilter';

export function Home() {
  const { overview, reload, api } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [categories, setCategories] = useState<Reference[]>([]);
  const [methods, setMethods] = useState<Reference[]>([]);
  const [referencesError, setReferencesError] = useState('');

  const loadReferences = useCallback(async () => {
    setReferencesError('');
    try {
      const [c, p] = await Promise.all([api.references('categories'), api.references('payment-methods')]);
      setCategories(c);
      setMethods(p);
    } catch (cause) {
      setReferencesError(apiMessage(cause, t('sub.referencesFailed')));
    }
  }, [api]);

  useEffect(() => { void loadReferences(); }, [loadReferences]);

  async function refresh() {
    setRefreshing(true);
    await Promise.all([reload(), loadReferences()]);
    setRefreshing(false);
  }

  if (!overview) return <View style={styles.page}><Txt tone="muted">{t('app.refreshing')}</Txt></View>;

  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <ScopeFilterControl />
      <MonthCard />
      {referencesError ? (
        <View style={ui.stack}>
          <Message kind="error" text={referencesError} />
          <Button kind="secondary" compact label={t('app.retry')} onPress={loadReferences} />
        </View>
      ) : null}
      <Commitments categories={categories} methods={methods}
        onReference={(kind, reference) => kind === 'categories'
          ? setCategories((list) => [...list, reference])
          : setMethods((list) => [...list, reference])} />
    </ScrollView>
  );
}

/** Pastille d'un abonnement : icône enregistrée, logo détecté (#51), ou initiale. */
function Mark({ commitment }: { commitment: Commitment }) {
  return <ProviderMark name={commitment.name} commitmentId={commitment.id} iconVersion={commitment.iconVersion} />;
}

function Commitments({ categories, methods, onReference }: {
  categories: Reference[];
  methods: Reference[];
  onReference: (kind: 'categories' | 'payment-methods', reference: Reference) => void;
}) {
  const { overview, admin, api, reload, scopeFilter } = useApp();
  const { colors } = useTheme();
  const [view, setView] = useState<ViewMode>(() => readViewMode());
  const [form, setForm] = useState<{ mode: FormMode; commitment: Commitment | null; revision: Revision | null } | null>(null);
  // Une seule action par ligne (#109) : menu « ⋯ », historique à la demande, suppression confirmée.
  const [menu, setMenu] = useState<Commitment | null>(null);
  const [historyOpen, setHistoryOpen] = useState<string[]>([]);
  const [removing, setRemoving] = useState<Commitment | null>(null);
  const [removeError, setRemoveError] = useState('');
  const [deleting, setDeleting] = useState<{ entry: Commitment; revision: Revision } | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  if (!overview) return null;
  const { commitments } = overview;
  const grid = view === 'grid';
  const proEnabled = overview.household.proEnabled ?? false;
  const filter = effectiveScope(scopeFilter, proEnabled);
  const visible = commitments.filter((item) => inScope(item, filter));

  function switchView() {
    const next = toggleView(view);
    saveViewMode(next);
    setView(next);
  }

  async function removeRevision() {
    if (!deleting || busy) return;
    setBusy(true);
    setDeleteError('');
    try {
      await api.deleteRevision(deleting.entry.id, deleting.revision.id);
      setDeleting(null);
      setFeedback(t('sub.revisionDeleted'));
      await reload();
    } catch (cause) {
      setDeleteError(apiMessage(cause, t('sub.revisionDeleteFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry() {
    if (!admin || !removing || busy) return;
    const entry = removing;
    setBusy(true);
    setRemoveError('');
    try {
      await api.deleteCommitment(entry.id);
      setRemoving(null);
      setFeedback(t('sub.deleted', { name: entry.name }));
      await reload();
    } catch (cause) {
      setRemoveError(apiMessage(cause, t('sub.deleteFailed')));
    } finally {
      setBusy(false);
    }
  }

  function onAction(commitment: Commitment, action: 'edit' | 'revision' | 'history' | 'delete') {
    setMenu(null);
    setFeedback('');
    if (action === 'edit' || action === 'revision') setForm({ mode: action, commitment, revision: null });
    else if (action === 'history') {
      setHistoryOpen((list) => list.includes(commitment.id) ? list.filter((id) => id !== commitment.id) : [...list, commitment.id]);
    } else {
      setRemoving(commitment);
      setRemoveError('');
    }
  }

  return (
    <View style={ui.stack}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Heading level={2}>{t('sub.title')}</Heading>
        <View style={ui.row}>
          <Button compact kind="secondary" label="" accessibilityLabel={grid ? t('sub.view.list') : t('sub.view.grid')}
            icon={grid ? <ListIcon color={colors.accent} /> : <GridIcon color={colors.accent} />} onPress={switchView} />
          <Button compact label={t('sub.add')} onPress={() => { setFeedback(''); setForm({ mode: 'create', commitment: null, revision: null }); }} />
        </View>
      </View>
      <Message text={feedback} />
      {commitments.length === 0 ? <Txt tone="muted">{t('sub.empty')}</Txt> : visible.length === 0 ? <Txt tone="muted">{t('scope.emptyCommitments')}</Txt> : (
        <View style={grid ? styles.grid : [styles.list, { borderTopColor: colors.border }]}>
          {visible.map((commitment) => {
            const category = categories.find(({ id }) => id === commitment.categoryId);
            const method = methods.find(({ id }) => id === commitment.paymentMethodId);
            const showHistory = historyOpen.includes(commitment.id);
            const status = commitment.status === 'ended'
              ? commitment.endDate ? t('sub.endedOn', { date: dateLabel(commitment.endDate) }) : t('sub.ended')
              : commitment.nextOccurrence ? t('sub.nextCharge', { date: dateLabel(commitment.nextOccurrence.date) }) : t('sub.noUpcoming');
            return (
              <View key={commitment.id} style={[grid
                ? [styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]
                : [styles.item, { borderBottomColor: colors.border }],
                proEnabled && commitment.professional && { borderLeftWidth: 3, borderLeftColor: colors.pro, paddingLeft: 10 }]}>
                <View style={grid ? undefined : styles.itemHead}>
                  <Pressable accessible={false} importantForAccessibility="no" onPress={() => setMenu(commitment)}
                    style={grid ? ui.stack : [ui.grow, styles.itemHead]}>
                    <View style={[ui.row, ui.grow, { flexWrap: 'nowrap', alignItems: 'flex-start' }, grid && { paddingRight: 40 }]}>
                      <Mark commitment={commitment} />
                      <View style={ui.grow}>
                        <Txt weight="semibold" numberOfLines={grid ? 2 : undefined}>{commitment.name}</Txt>
                        {proEnabled && commitment.professional ? <ProBadge /> : null}
                        <Txt tone="muted" size={13}>{status}</Txt>
                        {!grid && category ? <Txt tone="muted" size={13}>{t('sub.categoryLine', { name: category.name })}</Txt> : null}
                        {!grid && method ? <Txt tone="muted" size={13}>{t('sub.paymentLine', { name: method.name })}</Txt> : null}
                        {!grid && commitment.status === 'active' && commitment.endDate
                          ? <Txt tone="muted" size={13}>{t('sub.endsOn', { date: dateLabel(commitment.endDate) })}</Txt> : null}
                      </View>
                    </View>
                    <View style={grid ? undefined : { alignItems: 'flex-end' }}>
                      {commitment.nextOccurrence
                        ? <Txt weight="semibold" size={grid ? 17 : 15}>{formatMoney(commitment.nextOccurrence.amountCents, commitment.currency)}</Txt>
                        : null}
                      <Txt tone="muted" size={13}>{scheduleLabel(commitment.schedule)}</Txt>
                    </View>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('sub.actionsFor', { name: commitment.name })}
                    hitSlop={8} onPress={() => setMenu(commitment)}
                    style={[styles.more, grid && styles.moreGrid, { borderColor: colors.controlBorder, backgroundColor: colors.surface }]}>
                    <Txt tone="accent" weight="bold" size={16} style={{ lineHeight: 18 }}>⋯</Txt>
                  </Pressable>
                </View>
                {removing?.id === commitment.id ? (
                  <View style={[ui.stack, { marginTop: 10 }]}>
                    <Txt>{t('sub.deleteEntryConfirm', { name: commitment.name })}</Txt>
                    <Message kind="error" text={removeError} />
                    <View style={ui.row}>
                      <Button compact label={t('common.confirmDelete')} busy={busy} onPress={removeEntry} />
                      <Button compact kind="secondary" label={t('common.cancel')} onPress={() => setRemoving(null)} />
                    </View>
                  </View>
                ) : null}
                {showHistory ? (
                  <View style={[ui.stack, { marginTop: 10 }]} accessibilityLabel={t('sub.historyOf', { name: commitment.name })}>
                    {commitment.revisions.map((revision, index) => {
                      const allowed = revisionActions(admin, index);
                      return (
                        <View key={revision.id} style={[styles.revision, { borderLeftColor: colors.tintBorder }]}>
                          <Txt size={14}>
                            {dateLabel(revision.effectiveFrom)} — {formatMoney(revision.amountCents, commitment.currency)}
                            {revision.schedule ? ` (${scheduleLabel(revision.schedule).toLowerCase()})` : ''}
                          </Txt>
                          <View style={ui.row}>
                            {allowed.correct ? <Button compact kind="text" label={t('sub.correct')}
                              accessibilityLabel={t('sub.correctNamed', { date: dateLabel(revision.effectiveFrom), name: commitment.name })}
                              onPress={() => setForm({ mode: 'correction', commitment, revision })} /> : null}
                            {allowed.remove ? <Button compact kind="text" label={t('common.delete')}
                              accessibilityLabel={t('sub.deleteNamed', { date: dateLabel(revision.effectiveFrom), name: commitment.name })}
                              onPress={() => { setDeleting({ entry: commitment, revision }); setDeleteError(''); }} /> : null}
                          </View>
                          {deleting?.revision.id === revision.id ? (
                            <View style={ui.stack}>
                              <Txt>{t('sub.deleteConfirm', { date: dateLabel(revision.effectiveFrom) })}</Txt>
                              <Message kind="error" text={deleteError} />
                              <View style={ui.row}>
                                <Button compact label={t('common.confirmDelete')} busy={busy} onPress={removeRevision} />
                                <Button compact kind="secondary" label={t('common.cancel')} onPress={() => setDeleting(null)} />
                              </View>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
      <ActionSheet commitment={menu} admin={admin} history={!!menu && historyOpen.includes(menu.id)}
        onClose={() => setMenu(null)} onAction={onAction} />
      {form ? (
        <CommitmentForm mode={form.mode} commitment={form.commitment} revision={form.revision}
          categories={categories} methods={methods} onReference={onReference}
          onClose={() => setForm(null)}
          onSaved={async (message) => { setForm(null); setFeedback(message); await reload(); }} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 22, paddingBottom: 32 },
  list: { borderTopWidth: 1 },
  item: { borderBottomWidth: 1, paddingVertical: 12 },
  itemHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, borderWidth: 1, borderRadius: 12, padding: 12 },
  revision: { borderLeftWidth: 3, paddingLeft: 10, gap: 4 },
  more: { width: 36, height: 36, borderWidth: 1, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  moreGrid: { position: 'absolute', top: 0, right: 0 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, padding: 12, gap: 2 },
  sheetItem: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 8, borderTopWidth: 1, borderRadius: 6 },
});

/** Menu « ⋯ » d'un abonnement (RowMenu du web), en panneau qui monte du bas de l'écran. */
function ActionSheet({ commitment, admin, history, onClose, onAction }: {
  commitment: Commitment | null;
  admin: boolean;
  history: boolean;
  onClose: () => void;
  onAction: (commitment: Commitment, action: 'edit' | 'revision' | 'history' | 'delete') => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const items: { id: 'edit' | 'revision' | 'history' | 'delete'; label: string; danger?: boolean }[] = [
    { id: 'edit', label: t('common.edit') },
    { id: 'revision', label: t('sub.form.revision') },
    { id: 'history', label: history ? t('sub.historyHide') : t('sub.history') },
  ];
  if (admin) items.push({ id: 'delete', label: t('common.delete'), danger: true });
  return (
    <Modal visible={!!commitment} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.backdrop}>
        <ModalBackdrop onClose={onClose} />
        <View accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: insets.bottom + 12 }]}>
          <Txt weight="semibold" size={16} numberOfLines={1} style={{ paddingHorizontal: 8 }}>{commitment?.name}</Txt>
          {commitment ? items.map((item) => (
            <Pressable key={item.id} accessibilityRole="menuitem" onPress={() => onAction(commitment, item.id)}
              style={({ pressed }) => [styles.sheetItem, { borderTopColor: colors.border, backgroundColor: pressed ? colors.tint : 'transparent' }]}>
              <Txt weight="medium" size={16} style={{ color: item.danger ? colors.error : colors.text }}>{item.label}</Txt>
            </Pressable>
          )) : null}
          <Button kind="secondary" label={t('common.cancel')} onPress={onClose} style={{ marginTop: 6 }} />
        </View>
      </View>
    </Modal>
  );
}
