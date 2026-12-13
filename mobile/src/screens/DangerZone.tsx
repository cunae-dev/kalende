// Données et compte (#112, DangerZone.svelte du web) : vider les données du foyer (admin) et supprimer
// son compte. Rien ne part sans confirmation écrite : le nom du foyer pour la purge et la suppression
// du foyer, le mot de passe pour la suppression du compte.
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApp } from '../context';
import { canPurgeHousehold, deleteSheetState, wrongPassword } from '../danger-state.ts';
import { apiMessage, t, tp } from '../shared';
import { m } from '../texts';
import { useTheme } from '../theme';
import { Button, Card, Chips, Field, Heading, Message, Sheet, Txt, styles as ui } from '../ui';

export function DangerZone({ admin, householdName, onPurged, onAccountDeleted }: {
  admin: boolean;
  householdName: string;
  onPurged: () => Promise<void> | void;
  onAccountDeleted: (householdToo: boolean) => void;
}) {
  const { api } = useApp();
  const { colors } = useTheme();
  const [purging, setPurging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [purged, setPurged] = useState('');

  const danger = { borderColor: colors.error };

  return (
    <Card tinted>
      <Heading level={2}>{t('settings.danger.title')}</Heading>
      <Message text={purged} />
      {admin ? (
        <View style={ui.stack}>
          <Heading level={3}>{t('danger.purgeTitle')}</Heading>
          <Txt tone="muted" size={13}>{t('danger.purgeHelp')}</Txt>
          <Button kind="secondary" label={t('danger.purgeOpen')} style={danger} onPress={() => { setPurged(''); setPurging(true); }} />
        </View>
      ) : null}
      <View style={ui.stack}>
        <Heading level={3}>{t('danger.deleteTitle')}</Heading>
        <Txt tone="muted" size={13}>{t('danger.deleteHelp')}{admin ? ` ${t('danger.deleteHelpAdmin')}` : ''}</Txt>
        <Button kind="secondary" label={t('danger.deleteOpen')} style={danger} onPress={() => setDeleting(true)} />
      </View>
      {purging ? (
        <PurgeSheet householdName={householdName} onClose={() => setPurging(false)}
          onDone={async () => { setPurging(false); setPurged(t('danger.purged')); await onPurged(); }} />
      ) : null}
      {deleting ? (
        <DeleteSheet admin={admin} householdName={householdName} onClose={() => setDeleting(false)}
          onDone={(householdToo) => { setDeleting(false); onAccountDeleted(householdToo); }} api={api} />
      ) : null}
    </Card>
  );
}

function PurgeSheet({ householdName, onClose, onDone }: {
  householdName: string; onClose: () => void; onDone: () => Promise<void>;
}) {
  const { api } = useApp();
  const [counts, setCounts] = useState<{ commitments: number; incomes: number } | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void Promise.all([api.commitments(), api.incomes()])
      .then(([c, i]) => setCounts({ commitments: c.length, incomes: i.length }), () => setCounts(null));
  }, [api]);

  const canPurge = canPurgeHousehold({ householdName, name, password });

  async function purge() {
    if (busy || !canPurge) return;
    setBusy(true);
    setError('');
    try {
      // #115 : le nom du foyer et le mot de passe ; mauvais mot de passe = 422 invalid_password.
      await api.purgeHousehold(householdName, password);
      await onDone();
    } catch (cause) {
      setError(wrongPassword(cause) ? t('danger.wrongPassword') : apiMessage(cause, t('danger.purgeFailed')));
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible title={t('danger.purgeTitle')} onClose={onClose}>
      <Txt>{t('danger.purgeExplain')}</Txt>
      {counts ? (
        <Txt weight="semibold">
          {tp('danger.countCommitmentsOne', 'danger.countCommitmentsOther', counts.commitments)}
          {' · '}{tp('danger.countIncomesOne', 'danger.countIncomesOther', counts.incomes)} {t('danger.willBeDeleted')}
        </Txt>
      ) : null}
      <Message kind="alert" text={t('danger.purgeKeeps')} />
      <Txt tone="muted" size={13}>{m('danger.purgeBackupWeb')}</Txt>
      <Field label={t('danger.typeName', { name: householdName })} value={name} onChangeText={setName}
        autoCapitalize="none" autoCorrect={false} />
      <Field label={t('login.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
      <Message kind="error" text={error} />
      <View style={ui.row}>
        <Button label={busy ? t('danger.working') : t('danger.purgeConfirm')} busy={busy}
          disabled={!canPurge} onPress={purge} style={ui.grow} />
        <Button kind="secondary" label={t('common.cancel')} onPress={onClose} />
      </View>
    </Sheet>
  );
}

function DeleteSheet({ api, admin, householdName, onClose, onDone }: {
  api: ReturnType<typeof useApp>['api']; admin: boolean; householdName: string;
  onClose: () => void; onDone: (householdToo: boolean) => void;
}) {
  const [members, setMembers] = useState<number | null | undefined>(undefined);
  const [alsoHousehold, setAlsoHousehold] = useState(false);
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadMembers = useCallback(() => {
    setMembers(undefined);
    void api.users().then((list) => setMembers(list.length), () => setMembers(null));
  }, [api]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const state = deleteSheetState({ admin, members, alsoHousehold, householdName, name, password });

  async function remove() {
    if (busy || state.status !== 'ready' || !state.canDelete) return;
    setBusy(true);
    setError('');
    const householdToo = state.plan === 'household';
    try {
      // Contrat !127 : un admin emporte le foyer avec deleteHousehold ; le dernier membre l'emporte de lui-même.
      await api.deleteMe(password, householdToo && admin);
      onDone(householdToo);
    } catch (cause) {
      // Mauvais mot de passe : 422 invalid_password (la session reste ouverte).
      if (cause instanceof Error && 'code' in cause && cause.code === 'last_admin') setError(t('danger.lastAdmin'));
      else if (wrongPassword(cause)) setError(t('danger.wrongPassword'));
      else setError(apiMessage(cause, t('danger.deleteFailed')));
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  if (state.status !== 'ready') {
    return (
      <Sheet visible title={t('danger.deleteTitle')} onClose={onClose}>
        {state.status === 'loading' ? (
          <>
            <Txt tone="muted">{t('common.loading')}</Txt>
            <Button kind="secondary" label={t('common.cancel')} onPress={onClose} />
          </>
        ) : (
          <>
            <Message kind="error" text={t('app.refreshFailed')} />
            <View style={ui.row}>
              <Button label={t('app.retry')} onPress={loadMembers} style={ui.grow} />
              <Button kind="secondary" label={t('common.cancel')} onPress={onClose} />
            </View>
          </>
        )}
      </Sheet>
    );
  }

  return (
    <Sheet visible title={t('danger.deleteTitle')} onClose={onClose}>
      {state.lastMember ? <Message kind="alert" text={t('danger.lastMember')} /> : null}
      {admin && !state.lastMember ? (
        <Chips legend={t('danger.alsoHousehold')} value={alsoHousehold ? 'yes' : 'no'} onChange={(value) => setAlsoHousehold(value === 'yes')}
          options={[{ value: 'no', label: t('danger.onlyMe') }, { value: 'yes', label: t('danger.householdToo') }]} />
      ) : null}
      <Txt>{state.plan === 'household' ? t('danger.deleteHouseholdExplain') : t('danger.deleteAccountExplain')}</Txt>
      {state.needsName ? (
        <Field label={t('danger.typeName', { name: householdName })} value={name} onChangeText={setName}
          autoCapitalize="none" autoCorrect={false} />
      ) : null}
      <Field label={t('login.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
      <Message kind="error" text={error} />
      <View style={ui.row}>
        <Button label={busy ? t('danger.working') : state.plan === 'household' ? t('danger.deleteHouseholdConfirm') : t('danger.deleteAccountConfirm')}
          busy={busy} disabled={!state.canDelete} onPress={remove} style={ui.grow} />
        <Button kind="secondary" label={t('common.cancel')} onPress={onClose} />
      </View>
    </Sheet>
  );
}
