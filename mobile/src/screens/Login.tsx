// Serveur puis accès (AccessForm et MobileServer du web) : connexion, création de compte
// (quand le serveur ouvre l'inscription), validation par code à 6 chiffres et mot de passe oublié.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ServerInfo } from '../context';
import {
  ApiError, apiMessage, checkServer, createApi, extractCode, getFieldErrors, identifierKind,
  locale, readServer, saveServer, t, type FieldErrors, type Session,
} from '../shared';
import { initialServerChoice, resolveServerChoice } from '../server-choice';
import { extractResetToken } from '../reset-token';
import { m } from '../texts';
import { Button, Card, Check, Chips, Field, Heading, Message, Txt, styles as ui } from '../ui';

type AccessView = 'login' | 'signup' | 'code' | 'forgot' | 'forgot-sent' | 'reset';

export function Login({ server, notice, askServer, onServer, onSession, onChangeServer, openingError, retry }: {
  server: ServerInfo | null;
  notice: string;
  askServer?: boolean;
  onServer: () => void;
  onSession: (session: Session, info: ServerInfo) => void;
  onChangeServer?: () => void;
  openingError?: string;
  retry?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Txt weight="bold" size={34} style={{ letterSpacing: -1.5 }}>Kalende</Txt>
      {notice ? <Message text={notice} /> : null}
      {askServer || !server
        ? <ServerStep onServer={onServer} openingError={openingError} retry={retry} />
        : <AccessStep server={server} onSession={(session) => onSession(session, server)} onChangeServer={onChangeServer} />}
    </ScrollView>
  );
}

function ServerStep({ onServer, openingError, retry }: { onServer: () => void; openingError?: string; retry?: () => void }) {
  const [initial] = useState(() => initialServerChoice(readServer()));
  const [selfHosted, setSelfHosted] = useState(initial.selfHosted);
  const [customAddress, setCustomAddress] = useState(initial.customAddress);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);

  function toggleSelfHosted(next: boolean) {
    setSelfHosted(next);
    setError('');
  }

  async function submit() {
    if (submitting.current) return;
    const origin = resolveServerChoice(selfHosted, customAddress);
    if (!origin) {
      setError(t('server.invalid'));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const check = await checkServer(origin);
      if (check === 'ok') {
        saveServer(origin);
        onServer();
      } else if (check === 'not_kalende') {
        setError(t('server.notKalende'));
      } else {
        setError(selfHosted ? m('server.unreachableSelfHosted') : t('app.unreachable'));
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Card>
      <Heading level={2}>{t('server.title')}</Heading>
      <Txt tone="muted">{m('server.defaultSummary')}</Txt>
      <Check label={m('server.selfHosted')} value={selfHosted} onChange={toggleSelfHosted} disabled={busy} />
      {selfHosted ? (
        <>
          <Field label={t('server.address')} placeholder={m('server.selfHostedPlaceholder')} value={customAddress}
            onChangeText={(text) => { setCustomAddress(text); setError(''); }} editable={!busy}
            autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url"
            onSubmitEditing={() => void submit()} error={error || undefined} />
          <Txt tone="muted" size={13}>{m('server.certHint')}</Txt>
        </>
      ) : error ? <Message kind="error" text={error} /> : null}
      {openingError && !error ? <Message kind="error" text={openingError} /> : null}
      <Button label={busy ? m('login.checking') : t('server.continue')} busy={busy} onPress={() => void submit()} />
      {openingError && retry ? <Button kind="secondary" label={t('app.retry')} onPress={retry} /> : null}
    </Card>
  );
}

function AccessStep({ server, onSession, onChangeServer }: {
  server: ServerInfo; onSession: (session: Session) => void; onChangeServer?: () => void;
}) {
  const kind = identifierKind(server.mode, server.mailEnabled);
  const service = server.mode === 'multi';
  const signupOpen = service && server.signupOpen && !server.demo;
  const emailOnly = kind.type === 'email';
  const canReset = !server.demo && server.mailEnabled;
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';

  const [view, setView] = useState<AccessView>('login');
  const [identifier, setIdentifier] = useState(server.demo?.identifier ?? '');
  const [password, setPassword] = useState(server.demo?.password ?? '');
  const [signupEmail, setSignupEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [code, setCode] = useState('');
  const [codePassword, setCodePassword] = useState('');
  const [codeReason, setCodeReason] = useState<'signup' | 'login'>('signup');
  const [sentTo, setSentTo] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [fields, setFields] = useState<FieldErrors>(() => new Map());
  const submitting = useRef(false);

  const switchView = useCallback((next: AccessView) => {
    setView(next);
    setError('');
    setInfo('');
    setFields(new Map());
    setPassword(server.demo?.password ?? '');
  }, [server.demo?.password]);

  useEffect(() => {
    if (view === 'login') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!submitting.current) switchView('login');
      return true;
    });
    return () => subscription.remove();
  }, [view, switchView]);

  async function submitLogin() {
    const target = identifier.trim();
    if (submitting.current || !target || !password) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setFields(new Map());
    try {
      onSession(await createApi().login({ identifier: target, password }));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 403 && cause.code === 'email_not_verified') {
        setSignupEmail(target);
        setCodeReason('login');
        setCodePassword(password);
        setCode('');
        switchView('code');
      } else {
        setPassword(server.demo?.password ?? '');
        setFields(getFieldErrors(cause));
        setError(cause instanceof ApiError && cause.status === 401 ? kind.wrong : apiMessage(cause, t('app.unreachable')));
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function submitSignup() {
    if (submitting.current || !signupOpen) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setFields(new Map());
    try {
      await createApi().signup({
        email: signupEmail.trim(),
        password,
        displayName: displayName.trim(),
        householdName: householdName.trim(),
        currency: currency.trim().toUpperCase(),
        timezone: timezone.trim(),
        locale: locale(),
      });
      setCodeReason('signup');
      setCodePassword(password);
      setCode('');
      switchView('code');
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('app.unreachable')));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function submitVerify(nextCode = code) {
    if (submitting.current || nextCode.length !== 6 || !codePassword) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      onSession(await createApi().verifyCode(signupEmail.trim(), nextCode, codePassword));
    } catch (cause) {
      setCode('');
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('app.unreachable')));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function resendCode() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await createApi().resendVerification(signupEmail.trim());
      setInfo(t('login.resent', { email: signupEmail.trim() }));
    } catch (cause) {
      setError(apiMessage(cause, t('app.unreachable')));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function submitForgot() {
    const target = identifier.trim();
    if (submitting.current || !target) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setFields(new Map());
    try {
      await createApi().forgotPassword(target);
      setSentTo(target);
      setView('forgot-sent');
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('app.unreachable')));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function submitReset() {
    const token = extractResetToken(resetToken);
    if (submitting.current || !token || newPassword.length < 12) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setFields(new Map());
    try {
      await createApi().resetPassword(token, newPassword);
      setResetToken('');
      setNewPassword('');
      switchView('login');
      setInfo(m('reset.done'));
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('app.unreachable')));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const canSignup = !busy
    && displayName.trim().length > 0
    && signupEmail.trim().length > 0
    && password.length >= 12
    && householdName.trim().length > 0
    && currency.trim().length === 3
    && timezone.trim().length > 0;

  return (
    <View style={ui.stack}>
      <Card>
        {(view === 'login' || view === 'signup') && signupOpen ? (
          <Chips
            legend={t('login.switch')}
            value={view}
            onChange={(next) => switchView(next as AccessView)}
            options={[
              { value: 'login', label: t('login.tabLogin') },
              { value: 'signup', label: t('login.tabSignup') },
            ]}
          />
        ) : null}

        {view === 'login' ? (
          <>
            {!signupOpen ? <Heading level={2}>{t(server.demo ? 'demo.loginTitle' : 'login.title')}</Heading> : null}
            {server.demo ? <Txt tone="muted">{t('demo.loginNote')}</Txt> : null}
            <Field label={kind.label} value={identifier} onChangeText={setIdentifier} editable={!busy} maxLength={254}
              autoCapitalize="none" autoCorrect={false} autoComplete={emailOnly ? 'email' : 'username'}
              keyboardType={emailOnly ? 'email-address' : 'default'} textContentType={emailOnly ? 'emailAddress' : 'username'}
              error={fields.get('identifier')} />
            <Field label={t('login.password')} value={password} onChangeText={setPassword} editable={!busy} secureTextEntry
              autoComplete="current-password" textContentType="password" onSubmitEditing={() => void submitLogin()}
              error={fields.get('password')} />
            <Message kind="error" text={error} />
            <Message text={info} />
            <Button label={t(busy ? 'login.busy' : 'login.submit')} busy={busy}
              onPress={() => void submitLogin()} disabled={!identifier.trim() || !password} />
            {canReset ? <Button kind="text" label={t('login.forgotLink')} disabled={busy} onPress={() => switchView('forgot')} />
              : !server.demo && !service ? <Txt tone="muted" size={13}>{t('login.forgotHome')}</Txt> : null}
            {service && !signupOpen && !server.demo ? <Txt tone="muted" size={13}>{t('login.signupClosedNote')}</Txt> : null}
          </>
        ) : null}

        {view === 'signup' ? (
          <>
            <Field label={t('signup.displayName')} value={displayName} onChangeText={setDisplayName} editable={!busy}
              maxLength={100} error={fields.get('displayName')} />
            <Field label={t('acc.email')} value={signupEmail} onChangeText={setSignupEmail} editable={!busy}
              autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={254}
              error={fields.get('email')} />
            <Field label={t('login.password')} value={password} onChangeText={setPassword} editable={!busy}
              secureTextEntry maxLength={200} help={t('password.hint')} error={fields.get('password')} />
            <Field label={t('signup.household')} value={householdName} onChangeText={setHouseholdName} editable={!busy}
              maxLength={100} error={fields.get('householdName')} />
            <View style={ui.row}>
              <Field label={t('currency.label')} value={currency} onChangeText={setCurrency} editable={!busy}
                autoCapitalize="characters" autoCorrect={false} maxLength={3} error={fields.get('currency')} style={ui.grow} />
              <Field label={t('signup.timezone')} value={timezone} onChangeText={setTimezone} editable={!busy}
                autoCapitalize="none" autoCorrect={false} placeholder="Europe/Paris" error={fields.get('timezone')} style={ui.grow} />
            </View>
            <Txt tone="muted" size={13}>{t('signup.adminHint')}</Txt>
            <Message kind="error" text={error} />
            <Button label={t(busy ? 'signup.busy' : 'signup.submit')} busy={busy} disabled={!canSignup}
              onPress={() => void submitSignup()} />
          </>
        ) : null}

        {view === 'code' ? (
          <>
            <Heading level={2}>{t('code.title')}</Heading>
            <Txt tone="muted">
              {codeReason === 'login' ? t('code.notVerified') : t('code.sent', { email: signupEmail.trim() })}
            </Txt>
            <Field label={t('code.label')} value={code} onChangeText={(raw) => {
              const digits = extractCode(raw);
              setCode(digits);
              if (digits.length === 6 && codePassword) void submitVerify(digits);
            }} editable={!busy} keyboardType="number-pad" maxLength={12} help={t('code.hint')} />
            <Field label={t('login.password')} value={codePassword} onChangeText={setCodePassword} editable={!busy}
              secureTextEntry autoComplete="current-password" />
            <Message kind="error" text={error} />
            <Message text={info} />
            <Button label={t(busy ? 'code.busy' : 'code.submit')} busy={busy}
              disabled={code.length !== 6 || !codePassword} onPress={() => void submitVerify()} />
            <View style={ui.row}>
              <Button kind="secondary" label={t('code.resend')} disabled={busy} onPress={() => void resendCode()} />
              <Button kind="text" label={t('code.changeEmail')} disabled={busy} onPress={() => switchView('login')} />
            </View>
          </>
        ) : null}

        {view === 'forgot' ? (
          <>
            <Heading level={2}>{t('forgot.title')}</Heading>
            <Txt tone="muted">{t(service ? 'forgot.intro.service' : 'forgot.intro.home')}</Txt>
            <Field label={kind.label} value={identifier} onChangeText={setIdentifier} editable={!busy} maxLength={254}
              autoCapitalize="none" autoCorrect={false} keyboardType={emailOnly ? 'email-address' : 'default'}
              onSubmitEditing={() => void submitForgot()} error={fields.get('identifier')} />
            <Message kind="error" text={error} />
            <Button label={t(busy ? 'forgot.busy' : 'forgot.submit')} busy={busy} disabled={!identifier.trim()}
              onPress={() => void submitForgot()} />
            <Button kind="secondary" label={m('reset.haveToken')} disabled={busy} onPress={() => switchView('reset')} />
            <Button kind="text" label={t('forgot.back')} disabled={busy} onPress={() => switchView('login')} />
          </>
        ) : null}

        {view === 'forgot-sent' ? (
          <>
            <Heading level={2}>{t('forgot.sentTitle')}</Heading>
            <Txt tone="muted">{t('forgot.sent', { identifier: sentTo })}</Txt>
            <Button label={m('reset.haveToken')} onPress={() => switchView('reset')} />
            <Button kind="secondary" label={t('forgot.back')} onPress={() => switchView('login')} />
          </>
        ) : null}

        {view === 'reset' ? (
          <>
            <Heading level={2}>{t('reset.title')}</Heading>
            <Txt tone="muted">{t('reset.intro')}</Txt>
            <Field label={m('reset.tokenLabel')} placeholder={m('reset.tokenPlaceholder')} value={resetToken}
              onChangeText={setResetToken} editable={!busy} autoCapitalize="none" autoCorrect={false}
              error={fields.get('token')} />
            <Field label={m('reset.newPassword')} value={newPassword} onChangeText={setNewPassword}
              editable={!busy} secureTextEntry maxLength={200} help={t('password.hint')}
              error={fields.get('newPassword')} onSubmitEditing={() => void submitReset()} />
            <Message kind="error" text={error} />
            <Button label={busy ? t('common.saving') : t('reset.submit')} busy={busy}
              disabled={!extractResetToken(resetToken) || newPassword.length < 12}
              onPress={() => void submitReset()} />
            <Button kind="text" label={t('forgot.back')} disabled={busy} onPress={() => switchView('login')} />
          </>
        ) : null}
      </Card>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Txt tone="muted" size={13} style={ui.grow}>{m('settings.server', { server: readServer().replace('https://', '') })}</Txt>
        {onChangeServer ? <Button compact kind="text" label={m('login.serverEdit')} disabled={busy} onPress={onChangeServer} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 20, gap: 20 },
});
