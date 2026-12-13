// Changement de mot de passe (PasswordForm du web) : l'API ferme ensuite toutes les sessions.
import { useState } from 'react';
import { View } from 'react-native';
import { apiMessage, getFieldErrors, t, type FieldErrors, type KalendeApi } from '../shared';
import { Button, Field, Message, styles as ui } from '../ui';

export function PasswordForm({ api, forced, onChanged }: { api: KalendeApi; forced?: boolean; onChanged: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<FieldErrors>(new Map());

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    setFields(new Map());
    try {
      await api.changePassword(current, next);
      onChanged();
    } catch (cause) {
      setFields(getFieldErrors(cause));
      setError(apiMessage(cause, t('password.failed')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={ui.stack}>
      <Field label={t('password.current')} value={current} onChangeText={setCurrent} secureTextEntry
        autoComplete="current-password" error={fields.get('currentPassword')} />
      <Field label={t('password.new')} value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password"
        help={forced ? t('password.hintForced') : t('password.hint')} error={fields.get('newPassword')} />
      <Message kind="error" text={error} />
      <Button label={busy ? t('common.saving') : forced ? t('password.saveForced') : t('password.change')} busy={busy}
        disabled={!current || !next} onPress={submit} />
    </View>
  );
}
