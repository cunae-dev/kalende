<script lang="ts">
  // Jetons d'API (#113) : créer, lister, révoquer ses jetons personnels depuis Paramètres › Compte.
  // Le jeton n'est montré qu'une fois, juste après sa création ; seul son nom reste ensuite.
  import { onMount, tick } from 'svelte';
  import { apiMessage, type ApiToken, type KalendeApi, type TokenScope } from './api';
  import { dateLabel } from './format';
  import { getFieldErrors } from './field-errors';
  import { t } from './i18n';
  import { expiryChoices, expiryFromChoice, tokenExpired, type ExpiryChoice } from './tokens';

  let { api }: { api: KalendeApi } = $props();

  const expiryLabels = { '30': 'tokens.expiry30', '90': 'tokens.expiry90', '365': 'tokens.expiry365', never: 'tokens.expiryNever' } as const;

  let tokens = $state<ApiToken[] | null>(null);
  let loadError = $state('');
  let creating = $state(false);
  let name = $state('');
  let scope = $state<TokenScope>('read');
  let expiry = $state<ExpiryChoice>('90');
  let busy = $state(false);
  let error = $state('');
  let created = $state<{ name: string; token: string } | null>(null);
  let copied = $state(false);
  let revoking = $state<string | null>(null);
  let feedback = $state('');
  let opener = $state<HTMLButtonElement>();
  let secretInput = $state<HTMLInputElement>();

  async function load() {
    loadError = '';
    try {
      tokens = await api.tokens();
    } catch (cause) {
      loadError = apiMessage(cause, t('tokens.loadFailed'));
    }
  }

  // « Dernière utilisation » change quand un script se sert du jeton : la liste se relit quand on
  // revient sur l'onglet du navigateur (#117), sans minuterie.
  function onVisible() {
    if (document.visibilityState === 'visible' && !busy) void load();
  }

  onMount(() => {
    void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  });

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    busy = true;
    error = '';
    feedback = '';
    try {
      const result = await api.addToken({ name: name.trim(), scope, expiresAt: expiryFromChoice(expiry) });
      created = { name: result.name, token: result.token };
      copied = false;
      creating = false;
      name = '';
      await load();
      await tick();
      secretInput?.select();
    } catch (cause) {
      const fields = getFieldErrors(cause);
      error = fields.size ? [...fields.values()].flat().join(' ') : apiMessage(cause, t('tokens.createFailed'));
    } finally {
      busy = false;
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.token);
      copied = true;
    } catch {
      // Presse-papiers refusé : le jeton reste sélectionné dans le champ, à copier à la main.
      secretInput?.select();
    }
  }

  async function done() {
    created = null;
    await tick();
    opener?.focus();
  }

  async function revoke(token: ApiToken) {
    busy = true;
    feedback = '';
    try {
      await api.removeToken(token.id);
      feedback = t('tokens.revoked', { name: token.name });
      revoking = null;
      await load();
      await tick();
      opener?.focus();
    } catch (cause) {
      feedback = apiMessage(cause, t('tokens.revokeFailed'));
    } finally {
      busy = false;
    }
  }
</script>

<section class="settings-panel api-tokens" aria-labelledby="tokens-title">
  <div class="section-heading">
    <h2 id="tokens-title">{t('tokens.title')}</h2>
    {#if !creating && !created}
      <button type="button" class="secondary" bind:this={opener} onclick={() => { creating = true; error = ''; }}>{t('tokens.add')}</button>
    {/if}
  </div>
  <p class="empty-note">{t('tokens.intro')} <a href="https://doc.kalende.fr/jetons" target="_blank" rel="noopener">{t('tokens.docLink')}</a></p>

  {#if created}
    <!-- Le seul moment où le jeton est visible : il faut le copier maintenant. -->
    <div class="token-secret" role="group" aria-labelledby="token-secret-title">
      <h3 id="token-secret-title">{t('tokens.createdTitle', { name: created.name })}</h3>
      <p class="budget-alert">{t('tokens.onlyOnce')}</p>
      <div class="token-copy">
        <input bind:this={secretInput} readonly value={created.token} aria-label={t('tokens.secretLabel')} spellcheck="false" />
        <button type="button" onclick={copy}>{copied ? t('tokens.copied') : t('tokens.copy')}</button>
      </div>
      <button type="button" class="secondary" onclick={done}>{t('tokens.done')}</button>
    </div>
  {/if}

  {#if creating}
    <form class="stack" onsubmit={create}>
      <label>
        {t('tokens.name')}
        <input bind:value={name} maxlength="100" required placeholder={t('tokens.namePlaceholder')} />
      </label>
      <fieldset class="theme-choice">
        <legend>{t('tokens.scope')}</legend>
        <label class="check-field"><input type="radio" name="token-scope" value="read" bind:group={scope} /> {t('tokens.scopeRead')}</label>
        <label class="check-field"><input type="radio" name="token-scope" value="write" bind:group={scope} /> {t('tokens.scopeWrite')}</label>
      </fieldset>
      <label>
        {t('tokens.expiry')}
        <select bind:value={expiry}>
          {#each expiryChoices as choice (choice)}<option value={choice}>{t(expiryLabels[choice])}</option>{/each}
        </select>
      </label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="submit" disabled={busy || !name.trim()}>{busy ? t('common.saving') : t('tokens.create')}</button>
        <button type="button" class="secondary" onclick={() => { creating = false; }}>{t('common.cancel')}</button>
      </div>
    </form>
  {/if}

  <div role="status">{feedback}</div>
  {#if loadError}
    <p class="error" role="alert">{loadError}</p>
    <button type="button" class="secondary" onclick={load}>{t('app.retry')}</button>
  {:else if tokens && tokens.length === 0}
    <p class="empty-note">{t('tokens.empty')}</p>
  {:else if tokens}
    <ul class="entry-list token-list">
      {#each tokens as token (token.id)}
        <li>
          <div class="entry-name">
            <h3>{token.name}</h3>
            <p>
              {token.scope === 'write' ? t('tokens.scopeWrite') : t('tokens.scopeRead')} ·
              {token.expiresAt
                ? (tokenExpired(token) ? t('tokens.expired', { date: dateLabel(token.expiresAt.slice(0, 10)) }) : t('tokens.expires', { date: dateLabel(token.expiresAt.slice(0, 10)) }))
                : t('tokens.noExpiry')}
            </p>
            <p>{token.lastUsedAt ? t('tokens.lastUsed', { date: dateLabel(token.lastUsedAt.slice(0, 10)) }) : t('tokens.neverUsed')}</p>
          </div>
          <div class="entry-actions">
            {#if revoking === token.id}
              <button type="button" class="danger" disabled={busy} onclick={() => revoke(token)}>{t('tokens.confirmRevoke')}</button>
              <button type="button" class="secondary" onclick={() => { revoking = null; }}>{t('common.cancel')}</button>
            {:else}
              <button type="button" class="secondary" aria-label={t('tokens.revokeNamed', { name: token.name })}
                onclick={() => { revoking = token.id; }}>{t('tokens.revoke')}</button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>
