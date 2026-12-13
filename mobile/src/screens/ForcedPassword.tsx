// Mot de passe provisoire (#60) : l'API refuse tout le reste tant qu'il n'est pas remplacé.
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t, type KalendeApi } from '../shared';
import { Card, Heading, Txt } from '../ui';
import { PasswordForm } from './PasswordForm';

export function ForcedPassword({ api, onDone }: { api: KalendeApi; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: insets.top + 32 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Card>
        <Heading level={1}>{t('app.forcedPassword.title')}</Heading>
        <Txt>{t('app.forcedPassword.text')}</Txt>
        <PasswordForm api={api} forced onChanged={onDone} />
      </Card>
    </ScrollView>
  );
}
