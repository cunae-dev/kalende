// Paramètres, même agencement que le web (#106, décision du 30/11) : Apparence, Compte,
// Notifications, Administration. Sur téléphone, une liste de rubriques ; chacune s'ouvre en page,
// avec retour (bouton ou retour d'Android). Ce qui n'existe pas encore dans l'app est signalé.
import { useEffect, useState } from 'react';
import { BackHandler, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import { useApp } from '../context';
import { readLocalNotificationPrefs } from '../local-notifications';
import { syncLocalNotifications } from '../native-notifications';
import {
  apiMessage, colors as accentColors, getFieldErrors, locale, localeNames, locales, readServer, setLocale, settingsTabs, t,
  themes, type FieldErrors, type Locale, type MessageKey, type SettingsTab,
} from '../shared';
import { m } from '../texts';
import { SOURCE_CODE_URL } from '../source';
import { useTheme } from '../theme';
import { Button, Card, Check, Chips, Field, Heading, Message, Txt, styles as ui } from '../ui';
import { DangerZone } from './DangerZone';
import { Notifications } from './Notifications';
import { PasswordForm } from './PasswordForm';
import { ApiTokens } from './ApiTokens';

const labels: Record<SettingsTab, MessageKey> = {
  apparence: 'settings.tab.appearance',
  compte: 'settings.tab.account',
  notifications: 'settings.tab.notifications',
  administration: 'settings.tab.administration',
};
const hints: Record<SettingsTab, MessageKey> = {
  apparence: 'settings.hint.appearance',
  compte: 'settings.hint.account',
  notifications: 'settings.hint.notifications',
  administration: 'settings.hint.administration',
};

function openSourceCode() {
  void Linking.openURL(SOURCE_CODE_URL).catch(() => undefined);
}

export function Settings() {
  const { server, logout } = useApp();
  const { colors } = useTheme();
  const [tab, setTab] = useState<SettingsTab | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  // Retour d'Android : d'une rubrique vers la liste, avant de quitter les Paramètres.
  useEffect(() => {
    if (!tab) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setTab(null);
      return true;
    });
    return () => subscription.remove();
  }, [tab]);

  async function signOut() {
    // Échec et réessai : écran de fermeture d'App.tsx, qui remplace celui-ci.
    setLoggingOut(true);
    await logout();
  }

  if (tab) {
    return (
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={[ui.row, { flexWrap: 'nowrap' }]}>
          <Button compact kind="secondary" label="‹" accessibilityLabel={t('onboarding.back')} onPress={() => setTab(null)} />
          <Heading level={1} style={ui.grow}>{t(labels[tab])}</Heading>
        </View>
        {tab === 'apparence' ? <Appearance /> : null}
        {tab === 'compte' ? <Account /> : null}
        {tab === 'notifications' ? <Notifications /> : null}
        {tab === 'administration' ? <Administration /> : null}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View accessibilityLabel={t('settings.navLabel')} style={[styles.menu, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        {settingsTabs.map((id, index) => (
          <Pressable key={id} accessibilityRole="button" accessibilityHint={t(hints[id])} onPress={() => setTab(id)}
            style={({ pressed }) => [styles.menuItem, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
              pressed && { backgroundColor: colors.tint }]}>
            <View style={ui.grow}>
              <Txt weight="semibold" size={16}>{t(labels[id])}</Txt>
              <Txt tone="muted" size={13}>{t(hints[id])}</Txt>
            </View>
            <Txt tone="muted" size={20}>›</Txt>
          </Pressable>
        ))}
      </View>
      <Button kind="secondary" label={loggingOut ? t('header.loggingOut') : t('header.logout')} busy={loggingOut} onPress={signOut} />
      <View style={styles.footer}>
        <Txt tone="muted" size={12} style={styles.footerText}>
          {m('settings.version', { version: Constants.expoConfig?.version ?? '' })} · {server.version}
        </Txt>
        <View style={styles.footerLinks}>
          <Txt tone="muted" size={12}>{m('settings.license')} ·</Txt>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={m('settings.sourceCodeLabel')}
            hitSlop={8}
            onPress={openSourceCode}
            style={({ pressed }) => [styles.sourceLink, pressed && { opacity: 0.7 }]}
          >
            <Txt tone="accent" size={12} style={styles.sourceLinkText}>{m('settings.sourceCode')}</Txt>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

function Appearance() {
  const { api, server, session, overview, relocalize, onAccountChanged, changeServer } = useApp();
  const theme = useTheme();
  const demo = !!server.demo;
  const [langError, setLangError] = useState('');

  async function chooseLocale(next: Locale) {
    setLangError('');
    setLocale(next);
    relocalize();
    if (!demo && overview) {
      void syncLocalNotifications({
        api,
        today: overview.today,
        demo,
        prefs: readLocalNotificationPrefs(session.user.id),
      }).catch(() => undefined);
    }
    if (demo) return;
    try {
      onAccountChanged(await api.updateMe({ locale: next }));
    } catch {
      setLangError(t('lang.saveFailed'));
    }
  }

  return (
    <>
      <Card tinted>
        <Chips legend={t('lang.legend')} value={locale()} onChange={(value) => chooseLocale(value as Locale)}
          options={locales.map((code) => ({ value: code, label: localeNames[code] }))} />
        <Txt tone="muted" size={13}>{demo ? t('lang.helpDevice') : t('lang.help')}</Txt>
        <Message kind="error" text={langError} />
      </Card>
      <Card tinted>
        <Chips legend={t('theme.display')} value={theme.theme} onChange={(value) => theme.setTheme(value as typeof themes[number])}
          options={themes.map((value) => ({ value, label: t(`theme.${value}`) }))} />
        <Chips legend={t('theme.color')} value={theme.color} onChange={(value) => theme.setColor(value as typeof accentColors[number])}
          options={accentColors.map((value) => ({ value, label: t(`theme.color.${value}`) }))} />
        <Txt tone="muted" size={13}>{t('theme.help')}</Txt>
      </Card>
      <Card tinted>
        <Heading level={2}>{t('server.title')}</Heading>
        <Txt>{readServer().replace('https://', '')}</Txt>
        <Txt tone="muted" size={13}>{t('server.changeNote')}</Txt>
        <Button kind="secondary" label={t('server.change')} onPress={changeServer} />
      </Card>
    </>
  );
}

function Account() {
  const { api, session, server, onAccountChanged, endSession } = useApp();
  const user = session.user;
  const [name, setName] = useState(user.displayName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<FieldErrors>(new Map());
  const [status, setStatus] = useState('');

  async function saveName() {
    if (busy || !name.trim() || name.trim() === user.displayName) return;
    setBusy(true);
    setError('');
    setStatus('');
    setFields(new Map());
    try {
      onAccountChanged(await api.updateMe({ displayName: name.trim() }));
      setStatus(m('acc.saved'));
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('me.saveFailed')));
    } finally {
      setBusy(false);
    }
  }

  if (server.demo) return <Card tinted><Txt tone="muted">{t('demo.accountLocked')}</Txt></Card>;

  return (
    <>
      <Card tinted>
        <Heading level={2}>{t('settings.account')}</Heading>
        <Field label={t('acc.displayName')} value={name} onChangeText={setName} maxLength={100} error={fields.get('displayName')} />
        {user.email ? <Txt tone="muted" size={13}>{t('acc.email')} : {user.email}</Txt> : null}
        {user.username ? <Txt tone="muted" size={13}>{t('acc.username')} : {user.username}</Txt> : null}
        <Message kind="error" text={error} />
        <Message text={status} />
        <Button kind="secondary" label={busy ? t('common.saving') : t('common.save')} busy={busy}
          disabled={!name.trim() || name.trim() === user.displayName} onPress={saveName} />
      </Card>
      <Card tinted>
        <Heading level={2}>{t('login.password')}</Heading>
        <Txt tone="muted" size={13}>{t('settings.passwordNote')}</Txt>
        <PasswordForm api={api} onChanged={() => endSession(t('session.passwordChanged'))} />
      </Card>
      <ApiTokens />
    </>
  );
}

function Administration() {
  const { server, admin, overview, reload, endSession, openOnboarding } = useApp();
  const demo = !!server.demo;
  return (
    <>
      {!demo && !overview ? (
        <Card tinted>
          <Txt tone="muted">{t('app.refreshing')}</Txt>
          <Button compact kind="secondary" label={t('app.retry')} onPress={reload} />
        </Card>
      ) : null}
      {admin && !demo && overview ? <HouseholdOptions /> : null}
      {admin && !demo && overview ? (
        <Card tinted>
          <Heading level={2}>{m('onboarding.reopen')}</Heading>
          <Txt tone="muted" size={13}>{m('onboarding.reopenHelp')}</Txt>
          <Button kind="secondary" label={m('onboarding.reopen')} onPress={openOnboarding} />
        </Card>
      ) : null}
      <Card tinted>
        <Txt tone="muted" size={13}>{m('settings.webOnly')}</Txt>
      </Card>
      {!demo && overview ? (
        <DangerZone admin={admin} householdName={overview.household.name} onPurged={reload}
          onAccountDeleted={(householdToo) => endSession(t(householdToo ? 'session.householdDeleted' : 'session.accountDeleted'))} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16, paddingBottom: 32 },
  menu: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 10 },
  footer: { alignItems: 'center', gap: 2 },
  footerText: { textAlign: 'center' },
  footerLinks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 6 },
  sourceLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  sourceLinkText: { textDecorationLine: 'underline' },
});

/** Options du foyer (#105), admin : séparer les dépenses pro et perso. */
function HouseholdOptions() {
  const { api, overview, reload } = useApp();
  const enabled = overview?.household.proEnabled ?? false;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  async function toggle(next: boolean) {
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await api.setProEnabled(next);
      setFeedback(next ? t('pro.enabled') : t('pro.disabled'));
      await reload();
    } catch (cause) {
      setError(apiMessage(cause, t('pro.saveFailed')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card tinted>
      <Heading level={2}>{t('pro.optionsTitle')}</Heading>
      <Check label={t('pro.option')} value={enabled} onChange={toggle} disabled={busy} />
      <Txt tone="muted" size={13}>{t('pro.optionHelp')}</Txt>
      <Message kind="error" text={error} />
      <Message text={feedback} />
    </Card>
  );
}
