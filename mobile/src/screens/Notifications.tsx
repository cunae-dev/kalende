// Notifications (#133 + rappels locaux natifs Android & iOS) :
// 1. Rappels locaux sur cet appareil (expo-notifications, hors démo).
// 2. Webhook HTTPS du foyer (admin uniquement, hors démo).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useApp } from '../context';
import { localTodayIso } from '../date-utils';
import { webhookDocUrl } from '../help-url';
import { createLatestRequest } from '../latest-request';
import {
  anyLocalNotificationEnabled, clampMonthlyDay, monthlyPresetDays, readLocalNotificationPrefs,
  reminderDays, saveLocalNotificationPrefs, type LocalNotificationPrefs, type ReminderDays,
} from '../local-notifications';
import {
  clearLocalNotifications, getNotificationPermission, requestNotificationPermission,
  sendLocalTestNotification, syncLocalNotifications, type NotificationPermissionState,
} from '../native-notifications';
import {
  ApiError, apiMessage, buildWebhookInput, formatWebhookTime, generateWebhookSecret,
  getFieldErrors, locale, t, validateWebhookUrl, webhookDirty,
  type FieldErrors, type MessageKey, type WebhookConfig, type WebhookTestResult, type WebhookUrlError,
} from '../shared';
import { m } from '../texts';
import { useTheme } from '../theme';
import { Button, Card, Check, Chips, Field, Heading, Message, Txt, styles as ui } from '../ui';

const urlErrorKeys: Record<WebhookUrlError, MessageKey> = {
  required: 'webhook.urlRequired',
  https: 'webhook.urlHttps',
  credentials: 'webhook.urlCredentials',
  fragment: 'webhook.urlFragment',
  port: 'webhook.urlPort',
  tooLong: 'webhook.urlTooLong',
};

const canGenerateSecret = typeof (globalThis as { crypto?: { getRandomValues?: unknown } })
  .crypto?.getRandomValues === 'function';

function openWebhookDoc() {
  void Linking.openURL(webhookDocUrl(locale())).catch(() => undefined);
}

function WebhookDocLink() {
  return (
    <Pressable accessibilityRole="link" onPress={openWebhookDoc} hitSlop={8} style={styles.docLink}>
      <Txt tone="accent" style={styles.docLinkText}>{t('webhook.docLink')}</Txt>
    </Pressable>
  );
}

function StatusBadge({ label, active }: { label: string; active: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[
      styles.badge,
      {
        backgroundColor: active ? colors.tint : colors.surface,
        borderColor: active ? colors.tintBorder : colors.border,
      },
    ]}>
      <Txt size={12} weight="semibold" style={{ color: active ? colors.accent : colors.muted }}>
        {label}
      </Txt>
    </View>
  );
}

function dayLabel(days: ReminderDays): string {
  if (days === 1) return m('localNotif.day1');
  if (days === 7) return m('localNotif.day7');
  return m('localNotif.day3');
}

function LocalNotificationsCard() {
  const { api, session, server, overview } = useApp();
  const { colors } = useTheme();
  const demo = Boolean(server.demo);
  const userId = session.user.id;
  const today = overview?.today ?? localTodayIso();

  const [prefs, setPrefs] = useState<LocalNotificationPrefs>(() => readLocalNotificationPrefs(userId));
  const [permission, setPermission] = useState<NotificationPermissionState>('undetermined');
  const [scheduled, setScheduled] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  // Écran quitté (déconnexion pendant la demande d'autorisation) : ne plus rien programmer (#141).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    setPrefs(readLocalNotificationPrefs(userId));
    if (demo) return;
    let cancelled = false;
    const refreshPermission = () => {
      void getNotificationPermission().then((perm) => {
        if (!cancelled) setPermission(perm);
      });
    };
    refreshPermission();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshPermission();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [demo, userId]);

  const applyAndSync = useCallback(async (next: LocalNotificationPrefs) => {
    const wantsAny = anyLocalNotificationEnabled(next);
    setBusy(true);
    setError('');
    setStatus('');
    try {
      let perm = await getNotificationPermission();
      if (wantsAny && perm !== 'granted') {
        perm = await requestNotificationPermission();
      }
      if (!mounted.current) return;
      setPermission(perm);
      if (wantsAny && perm !== 'granted') {
        const disabled: LocalNotificationPrefs = { ...next, enabled: false, monthlyEnabled: false };
        saveLocalNotificationPrefs(userId, disabled);
        setPrefs(disabled);
        await clearLocalNotifications();
        setScheduled(0);
        return;
      }
      saveLocalNotificationPrefs(userId, next);
      setPrefs(next);
      const res = await syncLocalNotifications({ api, today, demo, prefs: next });
      setPermission(res.permission);
      setScheduled(res.scheduled);
    } catch {
      setError(m('localNotif.syncFailed'));
    } finally {
      setBusy(false);
    }
  }, [api, demo, today, userId]);

  async function onTestLocal() {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await sendLocalTestNotification();
      setStatus(m('localNotif.testSent'));
    } catch {
      setError(m('localNotif.testFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (demo) {
    return (
      <Card tinted>
        <Heading level={2}>{m('localNotif.title')}</Heading>
        <Txt tone="muted">{m('localNotif.demoNote')}</Txt>
      </Card>
    );
  }

  const scheduledText = scheduled === null
    ? ''
    : scheduled === 0
      ? m('localNotif.scheduledNone')
      : scheduled === 1
        ? m('localNotif.scheduledOne')
        : m('localNotif.scheduledMany', { count: scheduled });

  const anyActive = anyLocalNotificationEnabled(prefs) && permission === 'granted';

  function updateMonthlyDay(day: number) {
    const next: LocalNotificationPrefs = { ...prefs, monthlyDay: clampMonthlyDay(day) };
    if (prefs.monthlyEnabled && permission === 'granted') {
      void applyAndSync(next);
    } else {
      saveLocalNotificationPrefs(userId, next);
      setPrefs(next);
    }
  }

  return (
    <Card tinted>
      <View style={[ui.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
        <Heading level={2} style={ui.grow}>{m('localNotif.title')}</Heading>
        <StatusBadge
          label={anyActive ? t('webhook.stateOn') : t('webhook.stateOff')}
          active={anyActive}
        />
      </View>

      <Txt tone="muted">{m('localNotif.intro')}</Txt>

      <View style={[styles.toggleRow, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        <View style={ui.grow}>
          <Txt weight="semibold">{m('localNotif.enable')}</Txt>
          <Txt tone="muted" size={13}>{m('localNotif.enableHelp')}</Txt>
        </View>
        <Switch
          accessibilityLabel={m('localNotif.enable')}
          value={prefs.enabled && permission === 'granted'}
          onValueChange={(value) => { void applyAndSync({ ...prefs, enabled: value }); }}
          disabled={busy}
          trackColor={{ false: colors.controlBorder, true: colors.primary }}
          thumbColor={colors.dark ? colors.text : colors.surface}
        />
      </View>

      <Chips
        legend={m('localNotif.daysLegend')}
        value={String(prefs.daysBefore)}
        onChange={(value) => {
          const nextDays = Number(value) as ReminderDays;
          const next: LocalNotificationPrefs = { ...prefs, daysBefore: nextDays };
          if (prefs.enabled && permission === 'granted') {
            void applyAndSync(next);
          } else {
            saveLocalNotificationPrefs(userId, next);
            setPrefs(next);
          }
        }}
        options={reminderDays.map((days) => ({ value: String(days), label: dayLabel(days) }))}
      />

      <View style={[styles.toggleRow, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        <View style={ui.grow}>
          <Txt weight="semibold">{m('localNotif.monthlyEnable')}</Txt>
          <Txt tone="muted" size={13}>{m('localNotif.monthlyHelp')}</Txt>
        </View>
        <Switch
          accessibilityLabel={m('localNotif.monthlyEnable')}
          value={prefs.monthlyEnabled && permission === 'granted'}
          onValueChange={(value) => { void applyAndSync({ ...prefs, monthlyEnabled: value }); }}
          disabled={busy}
          trackColor={{ false: colors.controlBorder, true: colors.primary }}
          thumbColor={colors.dark ? colors.text : colors.surface}
        />
      </View>

      <View style={styles.group}>
        <Chips
          legend={m('localNotif.monthlyDayLegend')}
          value={String(prefs.monthlyDay)}
          onChange={(value) => updateMonthlyDay(Number(value))}
          options={monthlyPresetDays.map((day) => ({
            value: String(day),
            label: day === 1 ? m('localNotif.monthlyDayFirst') : String(day),
          }))}
        />
        <View style={[styles.stepperRow, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Button
            compact
            kind="secondary"
            label="−"
            accessibilityLabel={m('localNotif.monthlyPrevDay')}
            disabled={busy || prefs.monthlyDay <= 1}
            onPress={() => updateMonthlyDay(prefs.monthlyDay - 1)}
          />
          <Txt weight="semibold" style={styles.stepperValue}>
            {m('localNotif.monthlyDayValue', { day: prefs.monthlyDay })}
          </Txt>
          <Button
            compact
            kind="secondary"
            label="+"
            accessibilityLabel={m('localNotif.monthlyNextDay')}
            disabled={busy || prefs.monthlyDay >= 31}
            onPress={() => updateMonthlyDay(prefs.monthlyDay + 1)}
          />
        </View>
        {prefs.monthlyDay > 28 ? (
          <Txt tone="muted" size={12}>{m('localNotif.monthlyDayClampNote')}</Txt>
        ) : null}
      </View>

      {permission === 'denied' ? (
        <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Message kind="alert" text={m('localNotif.denied')} />
          <Button
            kind="secondary"
            label={m('localNotif.openSettings')}
            onPress={() => { void Linking.openSettings().catch(() => undefined); }}
          />
        </View>
      ) : null}

      {scheduledText ? <Txt tone="muted" size={13}>{scheduledText}</Txt> : null}
      <Message kind="error" text={error} />
      <Message kind="status" text={status} />

      {anyActive ? (
        <Button
          kind="secondary"
          label={m('localNotif.testButton')}
          busy={busy}
          disabled={busy}
          onPress={() => void onTestLocal()}
        />
      ) : null}
    </Card>
  );
}

export function Notifications() {
  return (
    <View style={ui.stack}>
      <LocalNotificationsCard />
      <WebhookNotifications />
    </View>
  );
}

function WebhookNotifications() {
  const { api, server, admin } = useApp();
  const { colors } = useTheme();
  const demo = Boolean(server.demo);
  const [requests] = useState(createLatestRequest);

  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [demoBlocked, setDemoBlocked] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [config, setConfig] = useState<WebhookConfig | null>(null);
  const [url, setUrl] = useState('');
  const [active, setActive] = useState(true);
  const [dueSoon, setDueSoon] = useState(true);
  const [limitExceeded, setLimitExceeded] = useState(true);
  const [secret, setSecret] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(() => new Map());
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [secretStatus, setSecretStatus] = useState('');
  const [testResult, setTestResult] = useState<WebhookTestResult | null>(null);
  const [testError, setTestError] = useState('');

  const busy = saving || testing || removing;
  const dirty = webhookDirty(config, { url, active, dueSoon, limitExceeded, secret, clearSecret });

  const applyConfig = useCallback((next: WebhookConfig | null) => {
    setConfig(next);
    if (next) {
      setUrl(next.url);
      setActive(next.active);
      setDueSoon(next.events.dueSoon);
      setLimitExceeded(next.events.limitExceeded);
    } else {
      setUrl('');
      setActive(true);
      setDueSoon(true);
      setLimitExceeded(true);
    }
    setSecret('');
    setClearSecret(false);
    setShowSecret(false);
  }, []);

  const load = useCallback(async () => {
    const isCurrent = requests.start();
    if (demo || !admin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setUnavailable(false);
    setDemoBlocked(false);
    setLoadError('');
    try {
      const next = await api.webhook();
      if (!isCurrent()) return;
      applyConfig(next);
    } catch (cause) {
      if (!isCurrent()) return;
      if (cause instanceof ApiError && cause.status === 404) {
        setUnavailable(true);
      } else if (cause instanceof ApiError && cause.code === 'demo_mode') {
        setDemoBlocked(true);
      } else {
        setLoadError(apiMessage(cause, t('webhook.loadFailed')));
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [admin, api, applyConfig, demo, requests]);

  useEffect(() => {
    void load();
    return () => requests.invalidate();
  }, [load, requests]);

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev.has(field)) return prev;
      return new Map([...prev].filter(([key]) => key !== field));
    });
  }

  function onGenerateSecret() {
    if (busy || !canGenerateSecret) return;
    try {
      setSecret(generateWebhookSecret());
      setClearSecret(false);
      setShowSecret(true);
      setSecretStatus(t('webhook.secretGenerated'));
      clearFieldError('secret');
    } catch {
      setFormError(t('webhook.saveFailed'));
    }
  }

  async function save() {
    if (busy) return;
    setFieldErrors(new Map());
    setFormError('');
    setFeedback('');

    const urlIssue = validateWebhookUrl(url);
    if (urlIssue) {
      setFieldErrors(new Map([['url', [t(urlErrorKeys[urlIssue])]]]));
      return;
    }

    const previousUrl = config?.url;
    setSaving(true);
    try {
      const saved = await api.saveWebhook(
        buildWebhookInput({ url, active, dueSoon, limitExceeded, secret, clearSecret }),
      );
      applyConfig(saved);
      setConfirmingRemove(false);
      setSecretStatus('');
      if (previousUrl !== saved.url) setTestResult(null);
      setFeedback(t('webhook.saved'));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        setUnavailable(true);
      } else {
        const fields = getFieldErrors(cause);
        setFieldErrors(fields);
        setFormError(
          fields.has('url') || fields.has('secret')
            ? ''
            : apiMessage(cause, t('webhook.saveFailed')),
        );
      }
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (busy || !config) return;
    setRemoving(true);
    setFormError('');
    setFeedback('');
    setTestError('');
    try {
      await api.deleteWebhook();
      applyConfig(null);
      setConfirmingRemove(false);
      setSecretStatus('');
      setTestResult(null);
      setFeedback(t('webhook.removed'));
    } catch (cause) {
      setFormError(apiMessage(cause, t('webhook.removeFailed')));
    } finally {
      setRemoving(false);
    }
  }

  async function sendTest() {
    if (busy || !config || dirty) return;
    setTesting(true);
    setTestResult(null);
    setTestError('');
    try {
      const result = await api.testWebhook();
      setTestResult(result);
      setConfig((prev) => (prev
        ? { ...prev, lastStatus: { at: new Date().toISOString(), ok: result.ok, code: result.status } }
        : prev));
      try {
        const latest = await api.webhook();
        if (latest) setConfig(latest);
      } catch {
        // Garde le résultat affiché même si la relecture de la date serveur échoue.
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) {
        setTestError(t('webhook.testRateLimited'));
      } else {
        setTestError(apiMessage(cause, t('webhook.testFailed')));
      }
    } finally {
      setTesting(false);
    }
  }

  if (demo || demoBlocked) {
    return (
      <Card tinted>
        <Heading level={2}>{t('settings.tab.notifications')}</Heading>
        <Txt tone="muted">{t('webhook.demoNote')}</Txt>
        <WebhookDocLink />
      </Card>
    );
  }

  if (!admin) {
    return (
      <Card tinted>
        <Heading level={2}>{t('settings.tab.notifications')}</Heading>
        <Txt tone="muted">{t('webhook.adminOnly')}</Txt>
        <WebhookDocLink />
      </Card>
    );
  }

  if (loading) {
    return (
      <Card tinted>
        <Heading level={2}>{t('settings.tab.notifications')}</Heading>
        <View style={ui.row}>
          <ActivityIndicator color={colors.primary} />
          <Txt tone="muted">{t('common.loading')}</Txt>
        </View>
      </Card>
    );
  }

  if (unavailable) {
    return (
      <Card tinted>
        <Heading level={2}>{t('settings.tab.notifications')}</Heading>
        <Txt tone="muted">{t('webhook.unavailable')}</Txt>
      </Card>
    );
  }

  if (loadError) {
    return (
      <Card tinted>
        <Heading level={2}>{t('settings.tab.notifications')}</Heading>
        <Message kind="error" text={loadError} />
        <Button kind="secondary" label={t('app.retry')} onPress={() => void load()} />
      </Card>
    );
  }

  const testMessage = testResult
    ? testResult.ok
      ? t('webhook.testOk', { code: testResult.status ?? '—', ms: testResult.durationMs })
      : testResult.status !== null
        ? t('webhook.testFailedCode', { code: testResult.status, ms: testResult.durationMs })
        : t('webhook.testFailedNoCode', { ms: testResult.durationMs })
    : '';

  return (
    <View style={ui.stack}>
      <Card tinted>
        <View style={[ui.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
          <Heading level={2} style={ui.grow}>{t('settings.tab.notifications')}</Heading>
          {config ? (
            <StatusBadge label={active ? t('webhook.stateOn') : t('webhook.stateOff')} active={active} />
          ) : null}
        </View>

        <Txt tone="muted">{t('webhook.intro')}</Txt>
        <WebhookDocLink />

        <View style={[styles.toggleRow, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <View style={ui.grow}>
            <Txt weight="semibold">{t('webhook.active')}</Txt>
            <Txt tone="muted" size={13}>{t('webhook.activeHelp')}</Txt>
          </View>
          <Switch
            accessibilityLabel={t('webhook.active')}
            value={active}
            onValueChange={setActive}
            disabled={busy}
            trackColor={{ false: colors.controlBorder, true: colors.primary }}
            thumbColor={colors.dark ? colors.text : colors.surface}
          />
        </View>

        <Field
          label={t('webhook.url')}
          value={url}
          onChangeText={(value) => { setUrl(value); clearFieldError('url'); }}
          placeholder={t('webhook.urlPlaceholder')}
          help={t('webhook.urlHelp')}
          error={fieldErrors.get('url')}
          editable={!busy}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          inputMode="url"
          maxLength={2048}
        />

        <View style={styles.group}>
          <Txt weight="semibold">{t('webhook.eventsLegend')}</Txt>
          <View style={styles.eventItem}>
            <Check label={t('webhook.eventDueSoon')} value={dueSoon} onChange={setDueSoon} disabled={busy} />
            <Txt tone="muted" size={13} style={styles.eventHelp}>{t('webhook.eventDueSoonHelp')}</Txt>
          </View>
          <View style={styles.eventItem}>
            <Check label={t('webhook.eventLimit')} value={limitExceeded} onChange={setLimitExceeded} disabled={busy} />
            <Txt tone="muted" size={13} style={styles.eventHelp}>{t('webhook.eventLimitHelp')}</Txt>
          </View>
          {!dueSoon && !limitExceeded ? (
            <Txt tone="muted" size={13}>{t('webhook.noEventsNote')}</Txt>
          ) : null}
        </View>

        <View style={styles.group}>
          {config?.hasSecret && !clearSecret && !secret ? (
            <Txt tone="muted" size={13}>{t('webhook.secretSaved')}</Txt>
          ) : null}

          {clearSecret ? (
            <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Txt weight="semibold">{t('webhook.secret')} <Txt tone="muted" size={13}>{t('webhook.secretOptional')}</Txt></Txt>
              <Message kind="alert" text={t('webhook.secretWillClear')} />
              <Button kind="secondary" label={t('webhook.keepSecret')} disabled={busy} onPress={() => setClearSecret(false)} />
            </View>
          ) : (
            <View style={styles.group}>
              <Field
                label={`${t('webhook.secret')} ${t('webhook.secretOptional')}`}
                value={secret}
                onChangeText={(value) => { setSecret(value); setSecretStatus(''); clearFieldError('secret'); }}
                placeholder={config?.hasSecret ? t('webhook.secretKeepPlaceholder') : t('webhook.secretPlaceholder')}
                error={fieldErrors.get('secret')}
                editable={!busy}
                secureTextEntry={!showSecret}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={512}
              />
              <View style={ui.row}>
                {canGenerateSecret ? (
                  <Button compact kind="secondary" label={t('webhook.generateSecret')} disabled={busy} onPress={onGenerateSecret} />
                ) : null}
                {secret ? (
                  <Button compact kind="secondary" label={showSecret ? t('webhook.hideSecret') : t('webhook.showSecret')}
                    disabled={busy} onPress={() => setShowSecret((value) => !value)} />
                ) : config?.hasSecret ? (
                  <Button compact kind="secondary" label={t('webhook.removeSecret')} disabled={busy}
                    onPress={() => { setClearSecret(true); setSecret(''); setShowSecret(false); setSecretStatus(''); }} />
                ) : null}
              </View>
            </View>
          )}

          {secret && showSecret ? (
            <View style={[styles.secretBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Txt selectable style={styles.mono}>{secret}</Txt>
            </View>
          ) : null}

          {secret.trim() ? <Message kind="alert" text={t('webhook.secretCopyNotice')} /> : null}
          {secretStatus ? <Txt tone="muted" size={13}>{secretStatus}</Txt> : null}
          <Txt tone="muted" size={13}>{t('webhook.secretHelp')}</Txt>
        </View>

        <Message kind="error" text={formError} />
        <Message kind="status" text={feedback} />

        <View style={ui.row}>
          <Button
            label={saving ? t('common.saving') : t('webhook.save')}
            busy={saving}
            disabled={busy || !url.trim()}
            onPress={() => void save()}
          />
          {config && !confirmingRemove ? (
            <Button
              kind="secondary"
              label={t('webhook.remove')}
              disabled={busy}
              style={{ borderColor: colors.error }}
              onPress={() => { setConfirmingRemove(true); setFormError(''); }}
            />
          ) : null}
        </View>

        {config && confirmingRemove ? (
          <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.error }]}>
            <Txt>{t('webhook.removePrompt')}</Txt>
            <View style={ui.row}>
              <Button
                label={removing ? t('danger.working') : t('webhook.confirmRemove')}
                busy={removing}
                disabled={busy}
                style={{ backgroundColor: colors.error, borderColor: colors.error }}
                onPress={() => void remove()}
              />
              <Button
                kind="secondary"
                label={t('common.cancel')}
                disabled={busy}
                onPress={() => setConfirmingRemove(false)}
              />
            </View>
          </View>
        ) : null}
      </Card>

      <Card tinted>
        <Heading level={2}>{t('webhook.testTitle')}</Heading>
        <Txt tone="muted">{t('webhook.testHelp')}</Txt>

        <Button
          kind="secondary"
          label={testing ? t('webhook.testing') : t('webhook.testButton')}
          busy={testing}
          disabled={busy || !config || dirty}
          onPress={() => void sendTest()}
        />

        {!config ? (
          <Txt tone="muted" size={13}>{t('webhook.testNeedSave')}</Txt>
        ) : dirty ? (
          <Txt tone="muted" size={13}>{t('webhook.testUnsaved')}</Txt>
        ) : null}

        {testError ? (
          <Message kind="error" text={testError} />
        ) : testResult ? (
          <Message kind={testResult.ok ? 'status' : 'error'} text={testMessage} />
        ) : null}

        <View style={[styles.lastBlock, { borderTopColor: colors.border }]}>
          <Heading level={3}>{t('webhook.lastTitle')}</Heading>
          {config?.lastStatus ? (
            <View style={ui.row}>
              <StatusBadge
                label={config.lastStatus.ok ? t('webhook.lastOk') : t('webhook.lastFail')}
                active={config.lastStatus.ok}
              />
              <Txt>
                {config.lastStatus.code !== null
                  ? t('webhook.lastCode', { code: config.lastStatus.code })
                  : t('webhook.lastNoCode')}
              </Txt>
              <Txt tone="muted" size={13}>{formatWebhookTime(config.lastStatus.at, locale())}</Txt>
            </View>
          ) : (
            <Txt tone="muted">{t('webhook.lastEmpty')}</Txt>
          )}
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  docLink: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  docLinkText: {
    textDecorationLine: 'underline',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
  },
  group: {
    gap: 8,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  stepperValue: {
    flex: 1,
    textAlign: 'center',
  },
  eventItem: {
    gap: 4,
  },
  eventHelp: {
    paddingLeft: 32,
  },
  box: {
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    gap: 10,
  },
  secretBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
  },
  mono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 13,
  },
  lastBlock: {
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 8,
  },
});
