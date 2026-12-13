// Jetons d'API (#113, ApiTokens.svelte du web) : créer, voir une seule fois, révoquer. Le secret
// s'affiche dans un texte sélectionnable (appui long, Copier du système) : aucune dépendance de
// presse-papiers ajoutée.
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import {
  apiMessage, dateLabel, expiryChoices, expiryFromChoice, t, tokenExpired,
  type ApiToken, type ExpiryChoice, type TokenScope,
} from '../shared';
import { useTheme } from '../theme';
import { Button, Card, Chips, Field, Heading, Message, Txt, styles as ui } from '../ui';

const expiryLabels = { '30': 'tokens.expiry30', '90': 'tokens.expiry90', '365': 'tokens.expiry365', never: 'tokens.expiryNever' } as const;

export function ApiTokens() {
  const { api } = useApp();
  const { colors } = useTheme();
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<TokenScope>('read');
  const [expiry, setExpiry] = useState<ExpiryChoice>('90');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<(ApiToken & { token: string }) | null>(null);
  const [revoking, setRevoking] = useState<ApiToken | null>(null);
  const [status, setStatus] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setTokens(await api.tokens());
    } catch (cause) {
      setLoadError(apiMessage(cause, t('tokens.loadFailed')));
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  async function create() {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await api.addToken({ name: name.trim(), scope, expiresAt: expiryFromChoice(expiry) });
      setCreated(result);
      setAdding(false);
      setName('');
      await load();
    } catch (cause) {
      setError(apiMessage(cause, t('tokens.createFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(token: ApiToken) {
    setBusy(true);
    setError('');
    try {
      await api.removeToken(token.id);
      setRevoking(null);
      setStatus(t('tokens.revoked', { name: token.name }));
      await load();
    } catch (cause) {
      setError(apiMessage(cause, t('tokens.revokeFailed')));
    } finally {
      setBusy(false);
    }
  }

  const day = (iso: string) => dateLabel(iso.slice(0, 10));

  return (
    <Card tinted>
      <Heading level={2}>{t('tokens.title')}</Heading>
      <Txt tone="muted" size={13}>{t('tokens.intro')}</Txt>
      <Message text={status} />
      {created ? (
        <View style={[ui.stack, { borderWidth: 2, borderColor: colors.tintBorder, backgroundColor: colors.tint, borderRadius: 10, padding: 12 }]}>
          <Txt weight="semibold">{t('tokens.createdTitle', { name: created.name })}</Txt>
          <Message kind="alert" text={t('tokens.onlyOnce')} />
          <View style={[styles.secretBox, { backgroundColor: colors.surface, borderColor: colors.controlBorder }]}>
            <Txt selectable accessibilityLabel={t('tokens.secretLabel')} style={{ fontFamily: 'monospace' }}>
              {created.token}
            </Txt>
          </View>
          <Button label={t('tokens.done')} onPress={() => setCreated(null)} />
        </View>
      ) : null}
      {loadError ? (
        <View style={ui.stack}>
          <Message kind="error" text={loadError} />
          <Button compact kind="secondary" label={t('app.retry')} onPress={load} />
        </View>
      ) : null}
      {tokens && tokens.length === 0 ? <Txt tone="muted">{t('tokens.empty')}</Txt> : null}
      {tokens?.map((token) => (
        <View key={token.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, gap: 4 }}>
          <Txt weight="semibold">{token.name}</Txt>
          <Txt tone="muted" size={13}>
            {token.scope === 'read' ? t('tokens.scopeRead') : t('tokens.scopeWrite')} · {token.expiresAt
              ? (tokenExpired(token) ? t('tokens.expired', { date: day(token.expiresAt) }) : t('tokens.expires', { date: day(token.expiresAt) }))
              : t('tokens.noExpiry')}
          </Txt>
          <Txt tone="muted" size={13}>{token.lastUsedAt ? t('tokens.lastUsed', { date: day(token.lastUsedAt) }) : t('tokens.neverUsed')}</Txt>
          {revoking?.id === token.id ? (
            <View style={ui.row}>
              <Button compact label={t('tokens.confirmRevoke')} busy={busy} onPress={() => revoke(token)} />
              <Button compact kind="secondary" label={t('common.cancel')} onPress={() => setRevoking(null)} />
            </View>
          ) : (
            <Button compact kind="text" label={t('tokens.revoke')} accessibilityLabel={t('tokens.revokeNamed', { name: token.name })}
              onPress={() => setRevoking(token)} style={{ alignSelf: 'flex-start' }} />
          )}
        </View>
      ))}
      {adding ? (
        <View style={ui.stack}>
          <Field label={t('tokens.name')} value={name} onChangeText={setName} maxLength={100} placeholder={t('tokens.namePlaceholder')} />
          <Chips legend={t('tokens.scope')} value={scope} onChange={(value) => setScope(value as TokenScope)}
            options={[{ value: 'read', label: t('tokens.scopeRead') }, { value: 'write', label: t('tokens.scopeWrite') }]} />
          <Chips legend={t('tokens.expiry')} value={expiry} onChange={(value) => setExpiry(value as ExpiryChoice)}
            options={expiryChoices.map((value) => ({ value, label: t(expiryLabels[value]) }))} />
          <Message kind="error" text={error} />
          <View style={ui.row}>
            <Button label={busy ? t('common.saving') : t('tokens.create')} busy={busy} disabled={!name.trim()} onPress={create} style={ui.grow} />
            <Button kind="secondary" label={t('common.cancel')} onPress={() => { setAdding(false); setError(''); }} />
          </View>
        </View>
      ) : (
        <>
          <Message kind="error" text={error} />
          <Button kind="secondary" label={t('tokens.add')} onPress={() => { setAdding(true); setStatus(''); }} />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  secretBox: { minHeight: 44, borderWidth: 1, borderRadius: 4, paddingHorizontal: 9, paddingVertical: 8, justifyContent: 'center' },
});
