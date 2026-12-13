<script lang="ts">
  // Lien « mot de passe oublié » ou invitation : /reinitialiser?token=… (#35, finitions #135).
  // Les deux utilisent POST /auth/password/reset ; aucune session n'est ouverte ensuite.
  import { onMount, tick } from 'svelte';
  import { resolve } from '$app/paths';
  import FieldFeedback from '../../lib/FieldFeedback.svelte';
  import { ApiError, apiMessage, createApi } from '../../lib/api';
  import { getFieldErrors, type FieldErrors } from '../../lib/field-errors';
  import { takeToken } from '../../lib/verification';
  import { t } from '../../lib/i18n';
  import { PASSWORD_MIN_LENGTH } from '../../lib/password';
  import '../../app.css';

  const api = createApi();
  let token = $state('');
  let ready = $state(false);
  let busy = $state(false);
  let password = $state('');
  let showPassword = $state(false);
  let error = $state('');
  let expired = $state(false);
  let saved = $state(false);
  let fieldErrors = $state<FieldErrors>(new Map());
  let passwordInput = $state<HTMLInputElement>();
  let loginLink = $state<HTMLAnchorElement>();

  // Thème et couleur : déjà posés pour toutes les pages par routes/+layout.ts.
  onMount(() => {
    token = takeToken(location, history);
    expired = !token;
    ready = true;
  });

  function clearPasswordError() {
    if (!fieldErrors.has('newPassword')) return;
    fieldErrors = new Map([...fieldErrors].filter(([key]) => key !== 'newPassword'));
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    error = '';
    fieldErrors = new Map();

    if (password.length < PASSWORD_MIN_LENGTH) {
      fieldErrors = new Map([['newPassword', [t('field.minLength', { limit: PASSWORD_MIN_LENGTH })]]]);
      await tick();
      passwordInput?.focus();
      return;
    }

    busy = true;
    try {
      await api.resetPassword(token, password);
      password = '';
      showPassword = false;
      saved = true;
      busy = false;
      await tick();
      loginLink?.focus();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'invalid_token') {
        expired = true;
      } else {
        const fields = getFieldErrors(cause);
        fieldErrors = fields;
        error = fields.has('newPassword') ? '' : apiMessage(cause, t('app.unreachable'));
        if (fields.has('newPassword')) {
          busy = false;
          await tick();
          passwordInput?.focus();
        }
      }
      password = '';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head>
  <title>{t('reset.pageTitle')}</title>
</svelte:head>

<header class="site-header">
  <div class="shell header-inner"><a class="wordmark" href={resolve('/')}>Kalende</a></div>
</header>

<main class="shell access-main">
  <section class="access-panel reset-panel" aria-labelledby="reset-title">
    {#if !ready}
      <div class="access-state">
        <h1 id="reset-title">{t('reset.title')}</h1>
        <p role="status">{t('common.loading')}</p>
      </div>
    {:else if saved}
      <div class="access-state access-view">
        <span class="access-mark ok" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <path d="M5 13l4 4L19 7" />
          </svg>
        </span>
        <h1 id="reset-title">{t('reset.savedTitle')}</h1>
        <p class="access-note" role="status">{t('session.passwordSaved')}</p>
        <a class="button-link" bind:this={loginLink} href={resolve('/')}>{t('link.toLogin')}</a>
      </div>
    {:else if expired}
      <div class="access-state access-view">
        <span class="access-mark fail" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16.5h.01" />
          </svg>
        </span>
        <h1 id="reset-title">{t('reset.expiredTitle')}</h1>
        <p class="error" role="alert">{t('error.invalid_token')}</p>
        <p class="access-note">{t('reset.expiredHelp')}</p>
        <a class="button-link" href={resolve('/')}>{t('link.toLogin')}</a>
      </div>
    {:else}
      <div class="access-head">
        <span class="access-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </span>
        <h1 id="reset-title">{t('reset.title')}</h1>
        <p class="access-note">{t('reset.intro')}</p>
      </div>
      <form class="stack" onsubmit={submit} novalidate>
        <fieldset class="stack" disabled={busy}>
          <div class="stack">
            <label for="reset-password">{t('password.new')}</label>
            <div class="password-row">
              <input bind:this={passwordInput} id="reset-password" type={showPassword ? 'text' : 'password'}
                name="newPassword" bind:value={password} oninput={clearPasswordError}
                autocomplete="new-password" minlength={PASSWORD_MIN_LENGTH} maxlength="200" required
                aria-invalid={fieldErrors.has('newPassword') ? true : undefined}
                aria-describedby={fieldErrors.has('newPassword') ? 'reset-hint reset-newPassword-error' : 'reset-hint'} />
              <button type="button" class="secondary" aria-pressed={showPassword}
                onclick={() => { showPassword = !showPassword; }}>
                {showPassword ? t('password.hide') : t('password.show')}
              </button>
            </div>
            <FieldFeedback errors={fieldErrors} field="newPassword" prefix="reset" />
            <small id="reset-hint">{t('password.hint')}</small>
          </div>
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <button type="submit">{busy ? t('common.saving') : t('reset.submit')}</button>
        </fieldset>
      </form>
    {/if}
  </section>
</main>
