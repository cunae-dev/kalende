<script lang="ts">
  // Notifications par webhook (#133) : un webhook HTTPS par foyer, réglé par l'administrateur.
  // Hors démo et admin uniquement : en mode démo ou pour un membre, aucune route webhook n'est appelée.
  import { onMount, tick } from 'svelte';
  import {
    ApiError, apiMessage, type KalendeApi, type WebhookConfig, type WebhookTestResult,
  } from './api';
  import FieldFeedback from './FieldFeedback.svelte';
  import { getFieldErrors, type FieldErrors } from './field-errors';
  import { locale, t, type MessageKey } from './i18n';
  import {
    buildWebhookInput, formatWebhookTime, generateWebhookSecret, validateWebhookUrl, webhookDirty,
    type WebhookUrlError,
  } from './webhook';

  let { api, admin, demo = false }: {
    api: KalendeApi;
    admin: boolean;
    demo?: boolean;
  } = $props();

  const urlErrorKeys: Record<WebhookUrlError, MessageKey> = {
    required: 'webhook.urlRequired',
    https: 'webhook.urlHttps',
    credentials: 'webhook.urlCredentials',
    fragment: 'webhook.urlFragment',
    port: 'webhook.urlPort',
    tooLong: 'webhook.urlTooLong',
  };

  let loading = $state(true);
  let unavailable = $state(false);
  let demoBlocked = $state(false);
  let loadError = $state('');

  let config = $state<WebhookConfig | null>(null);
  let url = $state('');
  let active = $state(true);
  let dueSoon = $state(true);
  let limitExceeded = $state(true);
  let secret = $state('');
  let clearSecret = $state(false);
  let showSecret = $state(false);
  let copied = $state(false);

  let saving = $state(false);
  let testing = $state(false);
  let removing = $state(false);
  let confirmingRemove = $state(false);

  let fieldErrors = $state<FieldErrors>(new Map());
  let formError = $state('');
  let feedback = $state('');
  let secretStatus = $state('');
  let testResult = $state<WebhookTestResult | null>(null);
  let testError = $state('');

  let urlInput = $state<HTMLInputElement>();
  let secretInput = $state<HTMLInputElement>();
  let removeOpenerBtn = $state<HTMLButtonElement>();
  let removeCancelBtn = $state<HTMLButtonElement>();

  const busy = $derived(saving || testing || removing);
  const dirty = $derived(webhookDirty(config, { url, active, dueSoon, limitExceeded, secret, clearSecret }));

  function applyConfig(next: WebhookConfig | null) {
    config = next;
    if (next) {
      url = next.url;
      active = next.active;
      dueSoon = next.events.dueSoon;
      limitExceeded = next.events.limitExceeded;
    } else {
      url = '';
      active = true;
      dueSoon = true;
      limitExceeded = true;
    }
    secret = '';
    clearSecret = false;
    showSecret = false;
    copied = false;
  }

  function clearFieldError(field: string) {
    if (!fieldErrors.has(field)) return;
    fieldErrors = new Map([...fieldErrors].filter(([key]) => key !== field));
  }

  async function load() {
    loading = true;
    unavailable = false;
    demoBlocked = false;
    loadError = '';
    try {
      applyConfig(await api.webhook());
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        unavailable = true;
      } else if (cause instanceof ApiError && cause.code === 'demo_mode') {
        demoBlocked = true;
      } else {
        loadError = apiMessage(cause, t('webhook.loadFailed'));
      }
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    if (demo || !admin) {
      loading = false;
      return;
    }
    void load();
  });

  async function generateSecret() {
    if (busy) return;
    secret = generateWebhookSecret();
    clearSecret = false;
    showSecret = true;
    copied = false;
    secretStatus = t('webhook.secretGenerated');
    clearFieldError('secret');
    await tick();
    secretInput?.select();
  }

  async function copySecret() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      copied = true;
    } catch {
      secretInput?.select();
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    fieldErrors = new Map();
    formError = '';
    feedback = '';

    const urlIssue = validateWebhookUrl(url);
    if (urlIssue) {
      fieldErrors = new Map([['url', [t(urlErrorKeys[urlIssue])]]]);
      await tick();
      urlInput?.focus();
      return;
    }

    const previousUrl = config?.url;
    saving = true;
    try {
      const saved = await api.saveWebhook(
        buildWebhookInput({ url, active, dueSoon, limitExceeded, secret, clearSecret }),
      );
      applyConfig(saved);
      confirmingRemove = false;
      secretStatus = '';
      if (previousUrl !== saved.url) testResult = null;
      feedback = t('webhook.saved');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        unavailable = true;
      } else {
        const fields = getFieldErrors(cause);
        fieldErrors = fields;
        formError = fields.has('url') || fields.has('secret')
          ? ''
          : apiMessage(cause, t('webhook.saveFailed'));
        if (fields.has('url')) {
          saving = false;
          await tick();
          urlInput?.focus();
        } else if (fields.has('secret')) {
          saving = false;
          await tick();
          secretInput?.focus();
        }
      }
    } finally {
      saving = false;
    }
  }

  async function askRemove() {
    confirmingRemove = true;
    formError = '';
    await tick();
    removeCancelBtn?.focus();
  }

  async function cancelRemove() {
    confirmingRemove = false;
    await tick();
    removeOpenerBtn?.focus();
  }

  async function remove() {
    if (busy || !config) return;
    removing = true;
    formError = '';
    feedback = '';
    testError = '';
    try {
      await api.deleteWebhook();
      applyConfig(null);
      confirmingRemove = false;
      secretStatus = '';
      testResult = null;
      feedback = t('webhook.removed');
      removing = false;
      await tick();
      urlInput?.focus();
    } catch (cause) {
      formError = apiMessage(cause, t('webhook.removeFailed'));
    } finally {
      removing = false;
    }
  }

  async function sendTest() {
    if (busy || !config || dirty) return;
    testing = true;
    testResult = null;
    testError = '';
    try {
      const result = await api.testWebhook();
      testResult = result;
      config = {
        ...config,
        lastStatus: { at: new Date().toISOString(), ok: result.ok, code: result.status },
      };
      try {
        const latest = await api.webhook();
        if (latest) config = latest;
      } catch {
        // Garde le résultat affiché même si la relecture de la date serveur échoue.
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) {
        testError = t('webhook.testRateLimited');
      } else {
        testError = apiMessage(cause, t('webhook.testFailed'));
      }
    } finally {
      testing = false;
    }
  }
</script>

{#snippet docLink()}
  <a href={locale() === 'en' ? 'https://doc.kalende.fr/en/api#webhook' : 'https://doc.kalende.fr/api#webhook'}
    target="_blank" rel="noopener">{t('webhook.docLink')}</a>
{/snippet}

{#if demo || demoBlocked}
  <section class="settings-panel webhook-panel" aria-labelledby="notifications-title">
    <h2 id="notifications-title">{t('settings.tab.notifications')}</h2>
    <p class="empty-note">{t('webhook.demoNote')}</p>
    <p class="empty-note">{@render docLink()}</p>
  </section>
{:else if !admin}
  <section class="settings-panel webhook-panel" aria-labelledby="notifications-title">
    <h2 id="notifications-title">{t('settings.tab.notifications')}</h2>
    <p class="empty-note">{t('webhook.adminOnly')}</p>
    <p class="empty-note">{@render docLink()}</p>
  </section>
{:else if loading}
  <section class="settings-panel webhook-panel" aria-labelledby="notifications-title">
    <h2 id="notifications-title">{t('settings.tab.notifications')}</h2>
    <p class="empty-note" role="status">{t('common.loading')}</p>
  </section>
{:else if unavailable}
  <section class="settings-panel webhook-panel" aria-labelledby="notifications-title">
    <h2 id="notifications-title">{t('settings.tab.notifications')}</h2>
    <p class="empty-note">{t('webhook.unavailable')}</p>
  </section>
{:else if loadError}
  <section class="settings-panel webhook-panel" aria-labelledby="notifications-title">
    <h2 id="notifications-title">{t('settings.tab.notifications')}</h2>
    <p class="error" role="alert">{loadError}</p>
    <div class="actions">
      <button type="button" class="secondary" onclick={load}>{t('app.retry')}</button>
    </div>
  </section>
{:else}
  <section class="settings-panel webhook-panel" aria-labelledby="notifications-title">
    <div class="section-heading">
      <h2 id="notifications-title">{t('settings.tab.notifications')}</h2>
      {#if config}
        <span class={['webhook-state', { on: active }]}>{active ? t('webhook.stateOn') : t('webhook.stateOff')}</span>
      {/if}
    </div>
    <p class="empty-note">{t('webhook.intro')} {@render docLink()}</p>

    <form class="stack" onsubmit={save} novalidate>
      <div class="webhook-toggle-row">
        <div class="webhook-toggle-copy">
          <span class="field-label" id="webhook-active-label">{t('webhook.active')}</span>
          <small id="webhook-active-help">{t('webhook.activeHelp')}</small>
        </div>
        <button type="button" role="switch" class="switch-control"
          aria-checked={active} aria-labelledby="webhook-active-label" aria-describedby="webhook-active-help"
          disabled={busy} onclick={() => { active = !active; }}>
          <span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span>
          <span>{active ? t('webhook.stateOn') : t('webhook.stateOff')}</span>
        </button>
      </div>

      <label for="webhook-url">
        {t('webhook.url')}
        <input bind:this={urlInput} id="webhook-url" name="url" type="url" inputmode="url"
          autocomplete="off" spellcheck="false" maxlength="2048" placeholder={t('webhook.urlPlaceholder')}
          disabled={busy} bind:value={url} oninput={() => clearFieldError('url')}
          aria-invalid={fieldErrors.has('url') ? true : undefined}
          aria-describedby={fieldErrors.has('url') ? 'webhook-url-help webhook-url-error' : 'webhook-url-help'} />
      </label>
      <small id="webhook-url-help">{t('webhook.urlHelp')}</small>
      <FieldFeedback errors={fieldErrors} field="url" prefix="webhook" />

      <fieldset class="webhook-events" disabled={busy}>
        <legend>{t('webhook.eventsLegend')}</legend>
        <label class="check-field webhook-event-option">
          <input type="checkbox" bind:checked={dueSoon} />
          <span class="webhook-event-copy">
            <span>{t('webhook.eventDueSoon')}</span>
            <small>{t('webhook.eventDueSoonHelp')}</small>
          </span>
        </label>
        <label class="check-field webhook-event-option">
          <input type="checkbox" bind:checked={limitExceeded} />
          <span class="webhook-event-copy">
            <span>{t('webhook.eventLimit')}</span>
            <small>{t('webhook.eventLimitHelp')}</small>
          </span>
        </label>
        {#if !dueSoon && !limitExceeded}
          <small class="empty-note">{t('webhook.noEventsNote')}</small>
        {/if}
      </fieldset>

      <div class="stack">
        <label for="webhook-secret">
          <span>{t('webhook.secret')} <span class="optional">{t('webhook.secretOptional')}</span></span>
        </label>
        {#if config?.hasSecret && !clearSecret && !secret}
          <small class="webhook-secret-state">{t('webhook.secretSaved')}</small>
        {/if}
        {#if clearSecret}
          <div class="confirm-box">
            <p>{t('webhook.secretWillClear')}</p>
            <div class="actions">
              <button type="button" class="secondary" disabled={busy} onclick={() => { clearSecret = false; }}>
                {t('webhook.keepSecret')}
              </button>
            </div>
          </div>
        {:else}
          <div class="webhook-secret-row">
            <input bind:this={secretInput} id="webhook-secret" name="secret"
              type={showSecret ? 'text' : 'password'} autocomplete="new-password" spellcheck="false"
              maxlength="512"
              placeholder={config?.hasSecret ? t('webhook.secretKeepPlaceholder') : t('webhook.secretPlaceholder')}
              disabled={busy} bind:value={secret}
              oninput={() => { copied = false; secretStatus = ''; clearFieldError('secret'); }}
              aria-invalid={fieldErrors.has('secret') ? true : undefined}
              aria-describedby={fieldErrors.has('secret') ? 'webhook-secret-help webhook-secret-error' : 'webhook-secret-help'} />
            <button type="button" class="secondary" disabled={busy} onclick={generateSecret}>
              {t('webhook.generateSecret')}
            </button>
            {#if secret}
              <button type="button" class="secondary" aria-pressed={showSecret} disabled={busy}
                onclick={() => { showSecret = !showSecret; }}>
                {showSecret ? t('webhook.hideSecret') : t('webhook.showSecret')}
              </button>
              <button type="button" class="secondary" disabled={busy} onclick={copySecret}>
                {copied ? t('webhook.copiedSecret') : t('webhook.copySecret')}
              </button>
            {:else if config?.hasSecret}
              <button type="button" class="secondary" disabled={busy}
                onclick={() => { clearSecret = true; secret = ''; showSecret = false; copied = false; secretStatus = ''; }}>
                {t('webhook.removeSecret')}
              </button>
            {/if}
          </div>
        {/if}
        {#if secret.trim()}
          <p class="budget-alert">{t('webhook.secretCopyNotice')}</p>
        {/if}
        <small id="webhook-secret-help">{t('webhook.secretHelp')}</small>
        <FieldFeedback errors={fieldErrors} field="secret" prefix="webhook" />
        <span class="visually-hidden" role="status">{secretStatus}</span>
      </div>

      {#if formError}<p class="error" role="alert">{formError}</p>{/if}
      <p class="webhook-feedback" role="status">{feedback}</p>

      <div class="actions">
        <button type="submit" aria-busy={saving || undefined} disabled={busy || !url.trim()}>
          {saving ? t('common.saving') : t('webhook.save')}
        </button>
        {#if config && !confirmingRemove}
          <button type="button" class="secondary danger-outline" bind:this={removeOpenerBtn}
            disabled={busy} onclick={askRemove}>
            {t('webhook.remove')}
          </button>
        {/if}
      </div>

      {#if config && confirmingRemove}
        <div class="confirm-box" role="group" aria-label={t('webhook.remove')}>
          <p>{t('webhook.removePrompt')}</p>
          <div class="actions">
            <button type="button" class="danger" aria-busy={removing || undefined} disabled={busy} onclick={remove}>
              {removing ? t('danger.working') : t('webhook.confirmRemove')}
            </button>
            <button type="button" class="secondary" bind:this={removeCancelBtn} disabled={busy} onclick={cancelRemove}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      {/if}
    </form>
  </section>

  <section class="settings-panel webhook-panel" aria-labelledby="webhook-test-title">
    <h2 id="webhook-test-title">{t('webhook.testTitle')}</h2>
    <p class="empty-note">{t('webhook.testHelp')}</p>

    <div class="actions">
      <button type="button" class="secondary webhook-test-btn" aria-busy={testing || undefined}
        disabled={busy || !config || dirty}
        aria-describedby={!config || dirty ? 'webhook-test-hint' : undefined}
        onclick={sendTest}>
        {testing ? t('webhook.testing') : t('webhook.testButton')}
      </button>
    </div>

    {#if !config}
      <small id="webhook-test-hint">{t('webhook.testNeedSave')}</small>
    {:else if dirty}
      <small id="webhook-test-hint">{t('webhook.testUnsaved')}</small>
    {/if}

    {#if testError}
      <p class="error" role="alert">{testError}</p>
    {:else if testResult}
      <p class={['webhook-result', { ok: testResult.ok, fail: !testResult.ok }]} role="status">
        {#if testResult.ok}
          {t('webhook.testOk', { code: testResult.status ?? '—', ms: testResult.durationMs })}
        {:else if testResult.status !== null}
          {t('webhook.testFailedCode', { code: testResult.status, ms: testResult.durationMs })}
        {:else}
          {t('webhook.testFailedNoCode', { ms: testResult.durationMs })}
        {/if}
      </p>
    {/if}

    <div class="webhook-last">
      <h3>{t('webhook.lastTitle')}</h3>
      {#if config?.lastStatus}
        <p class="webhook-last-line">
          <span class={['webhook-last-badge', { ok: config.lastStatus.ok, fail: !config.lastStatus.ok }]}>
            {config.lastStatus.ok ? t('webhook.lastOk') : t('webhook.lastFail')}
          </span>
          <span>
            {config.lastStatus.code !== null
              ? t('webhook.lastCode', { code: config.lastStatus.code })
              : t('webhook.lastNoCode')}
          </span>
          <small>{formatWebhookTime(config.lastStatus.at, locale())}</small>
        </p>
      {:else}
        <p class="empty-note">{t('webhook.lastEmpty')}</p>
      {/if}
    </div>
  </section>
{/if}
