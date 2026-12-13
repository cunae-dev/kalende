<script lang="ts">
  // Arrivée par le lien du mail de validation : /valider?token=… (#35).
  // Inscription : l'API ouvre une session (201). Nouvelle adresse d'un compte : 204, sans session (#60).
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import { ApiError, apiMessage, createApi } from '../../lib/api';
  import { saveSession } from '../../lib/session';
  import { takeToken } from '../../lib/verification';
  import { t } from '../../lib/i18n';
  import '../../app.css';

  let phase = $state<'checking' | 'password' | 'confirmed' | 'failed'>('checking');
  let error = $state('');
  let token = '';
  let password = $state('');
  let busy = $state(false);

  /** Inscription (#75) : le mot de passe choisi est redemandé ; le lien reste valable en attendant. */
  async function check(withPassword?: string) {
    try {
      const session = await createApi().verifyLink(token, withPassword);
      if (!session) {
        phase = 'confirmed';
        return;
      }
      saveSession(session);
      location.replace(resolve('/'));
    } catch (cause) {
      if (cause instanceof ApiError && (cause.code === 'password_required' || cause.code === 'invalid_password')) {
        phase = 'password';
        error = cause.code === 'invalid_password' ? t('error.invalid_password') : '';
        return;
      }
      phase = 'failed';
      // L'API répond invalid_code pour un jeton comme pour un code : ici, c'est un lien.
      error = cause instanceof ApiError && cause.status === 422
        ? t('error.invalid_token')
        : apiMessage(cause, t('app.unreachable'));
    }
  }

  async function submitPassword(event: SubmitEvent) {
    event.preventDefault();
    if (busy || password === '') return;
    busy = true;
    await check(password);
    busy = false;
  }

  onMount(async () => {
    token = takeToken(location, history) ?? '';
    if (!token) {
      phase = 'failed';
      error = t('verify.incomplete');
      return;
    }
    await check();
  });
</script>

<svelte:head>
  <title>{t('verify.pageTitle')}</title>
</svelte:head>

<header class="site-header">
  <div class="shell header-inner"><a class="wordmark" href={resolve('/')}>Kalende</a></div>
</header>

<main class="shell">
  <section class="access-panel" aria-labelledby="verify-title">
    <h1 id="verify-title">{t('verify.title')}</h1>
    {#if phase === 'checking'}
      <p role="status">{t('verify.checking')}</p>
    {:else if phase === 'password'}
      <p class="access-note">{t('verify.passwordIntro')}</p>
      <form class="stack" onsubmit={submitPassword}>
        <fieldset disabled={busy} class="stack">
          <label>
            {t('login.password')}
            <input type="password" name="password" bind:value={password} autocomplete="current-password" required />
          </label>
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <button type="submit" disabled={password === ''}>{t('verify.passwordSubmit')}</button>
        </fieldset>
      </form>
    {:else if phase === 'confirmed'}
      <p role="status">{t('verify.confirmed')}</p>
      <a class="button-link" href={resolve('/')}>{t('link.openApp')}</a>
    {:else}
      <p class="error" role="alert">{error}</p>
      <p class="access-note">{t('verify.failedHelp')}</p>
      <a class="button-link" href={resolve('/')}>{t('link.toLogin')}</a>
    {/if}
  </section>
</main>
