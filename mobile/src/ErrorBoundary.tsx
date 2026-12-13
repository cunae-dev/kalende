// Filet de sécurité : une erreur dans un écran affiche son message au lieu de fermer l'app.
// Le texte de l'erreur s'affiche tel quel : une capture suffit pour la corriger.
import { Component, type ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { t } from './shared';
import { Button, Message, Txt } from './ui';

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null; key?: string }> {
  state: { error: Error | null; key?: string } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(props: { resetKey?: string }, state: { error: Error | null; key?: string }) {
    // Changer d'onglet efface l'erreur précédente.
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Message kind="error" text={t('app.refreshFailed')} />
        <Txt tone="muted" size={12} selectable>{`${error.name}: ${error.message}`}</Txt>
        <Button kind="secondary" label={t('app.retry')} onPress={() => this.setState({ error: null })} />
      </ScrollView>
    );
  }
}
