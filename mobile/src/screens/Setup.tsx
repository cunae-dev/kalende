// Premier lancement d'un serveur auto-hébergé (#59, SetupForm.svelte du web) :
// crée le foyer et le premier compte administrateur directement depuis Android/iOS.
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  adminEmailNote, apiMessage, createApi, getFieldErrors, locale, readServer, t,
  type FieldErrors, type Session,
} from '../shared';
import { m } from '../texts';
import { Button, Card, Field, Heading, Message, Txt, styles as ui } from '../ui';

export function Setup({ mailEnabled, onSession, onChangeServer }: {
  mailEnabled: boolean;
  onSession: (session: Session) => void;
  onChangeServer: () => void;
}) {
  const insets = useSafeAreaInsets();
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
  const [code, setCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<FieldErrors>(() => new Map());
  const submitting = useRef(false);

  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setFields(new Map());
    try {
      const cleanEmail = email.trim();
      const session = await createApi().setup({
        code: code.trim(),
        displayName: displayName.trim(),
        username: username.trim(),
        ...(cleanEmail ? { email: cleanEmail } : {}),
        password,
        householdName: householdName.trim(),
        currency: currency.trim().toUpperCase(),
        timezone: timezone.trim(),
        locale: locale(),
      });
      onSession(session);
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('app.unreachable')));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const canSubmit = !busy
    && code.trim().length > 0
    && displayName.trim().length > 0
    && username.trim().length >= 3
    && password.length >= 12
    && householdName.trim().length > 0
    && currency.trim().length === 3
    && timezone.trim().length > 0;

  return (
    <ScrollView
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Txt weight="bold" size={34} style={{ letterSpacing: -1.5 }}>Kalende</Txt>
      <Card>
        <Heading level={2}>{t('setup.title')}</Heading>
        <Txt tone="muted">{t('setup.intro')}</Txt>
        <Field label={t('setup.code')} value={code} onChangeText={setCode} editable={!busy}
          autoCapitalize="characters" autoCorrect={false} maxLength={200}
          help={t('setup.codeHint')} error={fields.get('code')} />
        <Field label={t('signup.displayName')} value={displayName} onChangeText={setDisplayName}
          editable={!busy} maxLength={100} error={fields.get('displayName')} />
        <Field label={t('acc.username')} value={username} onChangeText={setUsername} editable={!busy}
          autoCapitalize="none" autoCorrect={false} maxLength={50}
          help={t('setup.usernameHint')} error={fields.get('username')} />
        <Field label={t('login.password')} value={password} onChangeText={setPassword} editable={!busy}
          secureTextEntry maxLength={200} help={t('password.hint')} error={fields.get('password')} />
        <Field label={`${t('acc.email')} ${t('common.optional')}`} value={email} onChangeText={setEmail}
          editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
          maxLength={254} help={adminEmailNote(mailEnabled)} error={fields.get('email')} />
        <Field label={t('signup.household')} value={householdName} onChangeText={setHouseholdName}
          editable={!busy} maxLength={100} error={fields.get('householdName')} />
        <View style={ui.row}>
          <Field label={t('currency.label')} value={currency} onChangeText={setCurrency} editable={!busy}
            autoCapitalize="characters" autoCorrect={false} maxLength={3} error={fields.get('currency')} style={ui.grow} />
          <Field label={t('signup.timezone')} value={timezone} onChangeText={setTimezone} editable={!busy}
            autoCapitalize="none" autoCorrect={false} placeholder="Europe/Paris" error={fields.get('timezone')} style={ui.grow} />
        </View>
        <Message kind="error" text={error} />
        <Button label={busy ? t('setup.busy') : t('setup.submit')} busy={busy} disabled={!canSubmit} onPress={() => void submit()} />
      </Card>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Txt tone="muted" size={13} style={ui.grow}>{m('settings.server', { server: readServer().replace('https://', '') })}</Txt>
        <Button compact kind="text" label={m('login.serverEdit')} disabled={busy} onPress={onChangeServer} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 20, gap: 20 },
});
