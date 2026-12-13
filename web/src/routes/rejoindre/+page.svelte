<script lang="ts">
  // Arrivée par le lien du mail « rejoindre un espace » : /rejoindre?token=… (#139).
  // Un compte n'a qu'un espace : le rejoindre fait quitter le sien. Il faut être connecté au compte
  // invité ; l'aperçu dit ce que coûte le départ, puis la personne confirme.
  import { onMount, tick } from 'svelte';
  import { resolve } from '$app/paths';
  import AccessForm from '../../lib/AccessForm.svelte';
  import { ApiError, apiMessage, createApi, type JoinPreview, type Meta, type Session } from '../../lib/api';
  import { canConfirm, maybeJoined, retryable, unknownOutcome } from '../../lib/join';
  import { readSession, saveSession } from '../../lib/session';
  import { takeToken } from '../../lib/verification';
  import { t, tp } from '../../lib/i18n';
  import '../../app.css';

  type AccessMeta = Required<Pick<Meta, 'mode' | 'signupOpen' | 'mailEnabled' | 'demo'>>;

  let phase = $state<'checking' | 'login' | 'preview' | 'joined' | 'uncertain' | 'failed'>('checking');
  let meta = $state<AccessMeta>();
  let session = $state<Session | null>(null);
  let preview = $state<JoinPreview>();
  let error = $state('');
  // Erreur qui se règle en changeant de compte (lien envoyé à une autre adresse).
  let wrongAccount = $state(false);
  let confirmDelete = $state(false);
  let busy = $state(false);
  let rechecking = $state(false);
  // Résultat d'une nouvelle vérification, lu par les lecteurs d'écran.
  let note = $state('');
  // Panne passagère : le lien n'est plus dans l'adresse, on réessaie donc depuis la page.
  let canRetry = $state(false);
  // Une confirmation est partie sans réponse : elle a pu aboutir.
  let unanswered = false;
  let token = '';
  let title = $state<HTMLElement>();
  let intro = $state<HTMLElement>();
  let joinError = $state<HTMLElement>();

  const names = $derived(preview ? { household: preview.householdName, current: preview.currentHouseholdName } : { household: '', current: '' });
  const canJoin = $derived(canConfirm(preview, confirmDelete));

  /** Après une action, le bouton utilisé a pu disparaître : le focus va en tête de l'écran affiché. */
  async function focusTop() {
    await tick();
    (title ?? intro)?.focus();
  }

  function fail(cause: unknown) {
    phase = 'failed';
    wrongAccount = cause instanceof ApiError && cause.code === 'wrong_account';
    canRetry = retryable(cause);
    error = apiMessage(cause, t('app.unreachable'));
  }

  function show(answer: JoinPreview) {
    preview = answer;
    // Chaque aperçu se confirme à nouveau.
    confirmDelete = false;
    error = '';
    note = '';
    phase = 'preview';
  }

  function refused(cause: unknown) {
    if (cause instanceof ApiError && cause.status === 401) signedOut();
    else if (maybeJoined(unanswered, cause)) phase = 'uncertain';
    else fail(cause);
  }

  async function loadPreview(active: Session) {
    phase = 'checking';
    session = active;
    confirmDelete = false;
    try {
      show(await createApi({ token: active.token }).joinPreview(token));
    } catch (cause) {
      refused(cause);
    }
  }

  // Dernier admin : un autre a pu être nommé dans l'autre onglet. L'aperçu reste affiché pendant la
  // vérification, et une panne laisse le bouton en place.
  async function recheck() {
    if (rechecking || !session) return;
    rechecking = true;
    error = '';
    note = t('join.checking');
    try {
      const answer = await createApi({ token: session.token }).joinPreview(token);
      show(answer);
      if (answer.outcome === 'last_admin') note = t('join.stillLastAdmin', names);
      else await focusTop();
    } catch (cause) {
      note = '';
      if (retryable(cause)) {
        error = apiMessage(cause, t('app.unreachable'));
      } else {
        refused(cause);
        await focusTop();
      }
    } finally {
      rechecking = false;
    }
  }

  async function retry() {
    if (session) await loadPreview(session);
    else await start();
    await focusTop();
  }

  function signedOut() {
    saveSession(null);
    session = null;
    // Un autre compte peut se connecter : rien ne reste de l'aperçu précédent.
    preview = undefined;
    unanswered = false;
    wrongAccount = false;
    error = '';
    phase = 'login';
  }

  async function switchAccount() {
    if (session) await createApi({ token: session.token }).logout().catch(() => undefined);
    signedOut();
    await focusTop();
  }

  async function onSession(active: Session) {
    saveSession(active);
    await loadPreview(active);
    await focusTop();
  }

  async function join(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !session || !canJoin || !preview) return;
    busy = true;
    error = '';
    note = '';
    try {
      const { user } = await createApi({ token: session.token }).join(token, preview.outcome === 'delete_household');
      // Même session, nouvel espace : l'application relit le compte à l'ouverture.
      saveSession({ ...session, user });
      phase = 'joined';
    } catch (cause) {
      confirmDelete = false;
      if (cause instanceof ApiError && (cause.code === 'last_admin' || cause.code === 'household_deletion_required')) {
        // L'espace actuel a changé depuis l'aperçu (membre parti, admin retiré) : on le redemande.
        await loadPreview(session);
        if (phase === 'preview') note = t('join.changed');
      } else if (retryable(cause)) {
        unanswered ||= unknownOutcome(cause);
        error = apiMessage(cause, t('app.unreachable'));
      } else {
        refused(cause);
      }
    } finally {
      busy = false;
    }
    await tick();
    (joinError ?? title ?? intro)?.focus();
  }

  async function start() {
    phase = 'checking';
    try {
      const answer = await createApi().meta();
      if (!answer.mode) throw new Error('server too old');
      // Démo (#65) : le compte public ne quitte pas son espace.
      if (answer.demo) {
        phase = 'failed';
        canRetry = false;
        error = t('error.demo_mode');
        return;
      }
      meta = { mode: answer.mode, signupOpen: answer.signupOpen, mailEnabled: answer.mailEnabled ?? false, demo: null };
    } catch (cause) {
      fail(cause);
      return;
    }
    const stored = readSession();
    if (stored && Date.parse(stored.expiresAt) > Date.now()) await loadPreview(stored);
    else signedOut();
  }

  onMount(() => {
    token = takeToken(location, history) ?? '';
    if (token) {
      void start();
      return;
    }
    phase = 'failed';
    error = t('join.incomplete');
  });
</script>

<svelte:head>
  <title>{t('join.pageTitle')}</title>
</svelte:head>

<header class="site-header">
  <div class="shell header-inner"><a class="wordmark" href={busy ? undefined : resolve('/')} aria-disabled={busy || undefined}>Kalende</a></div>
</header>

<main class="shell">
  {#if phase === 'login' && meta}
    <p class="access-panel join-intro" tabindex="-1" bind:this={intro}>{t('join.loginIntro')}</p>
    <AccessForm {meta} {onSession} />
  {:else}
    <section class="access-panel" aria-labelledby="join-title">
      <h1 id="join-title" tabindex="-1" bind:this={title}>{preview && phase !== 'failed' ? t('join.titleNamed', names) : t('join.title')}</h1>
      {#if phase === 'checking'}
        <p role="status">{t('join.checking')}</p>
      {:else if phase === 'preview' && preview}
        <p>{t(preview.role === 'admin' ? 'join.invited.admin' : 'join.invited.user', names)}</p>
        <div class="join-warning" role="note" aria-labelledby="join-warning-title">
          <h2 id="join-warning-title">{t('join.warningTitle')}</h2>
          <p>{t('join.warning', names)}</p>
          {#if preview.outcome === 'leave'}
            <p>{t('join.leave', names)}</p>
          {:else if preview.outcome === 'delete_household'}
            <!-- Nouvel onglet : l'invitation reste ouverte ici (le jeton n'est plus dans l'adresse). rel=opener :
                 la session (sessionStorage) n'est copiée dans l'onglet qu'avec un opener ; même origine. -->
            <p><strong>{t('join.deleteWarning', names)}</strong></p>
            <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve('/') suivi de l'onglet Administration -->
            <a href={`${resolve('/')}#parametres/administration`} target="_blank" rel="opener">{t('join.exportLink')}</a>
          {:else}
            <p><strong>{t('join.lastAdmin', names)}</strong></p>
            <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve('/') suivi de l'onglet Administration -->
            <a href={`${resolve('/')}#parametres/administration`} target="_blank" rel="opener">{t('join.lastAdminLink')}</a>
          {/if}
          {#if preview.removedIncomes > 0}
            <p>{tp('join.incomes.one', 'join.incomes.other', preview.removedIncomes, names)}</p>
          {/if}
        </div>
        {#if note || preview.outcome === 'last_admin'}<p role="status">{note}</p>{/if}
        {#if preview.outcome === 'last_admin'}
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <!-- aria-disabled plutôt que disabled : le focus reste sur le bouton pendant la vérification. -->
          <button type="button" class="join-recheck" aria-disabled={rechecking} onclick={recheck}>{t('join.recheck')}</button>
        {:else}
          <form class="stack join-form" onsubmit={join}>
            <fieldset disabled={busy} class="stack">
              {#if preview.outcome === 'delete_household'}
                <label class="check-field">
                  <input type="checkbox" bind:checked={confirmDelete} />
                  {t('join.confirmDelete', names)}
                </label>
              {/if}
              <p class="access-note">{t('join.signOut')}</p>
              {#if error}<p class="error" role="alert" tabindex="-1" bind:this={joinError}>{error}</p>{/if}
              <button type="submit" disabled={!canJoin}>{busy ? t('join.busy') : t('join.submit', names)}</button>
            </fieldset>
          </form>
        {/if}
        <!-- Pendant l'envoi, plus de lien : partir laisserait croire que rien n'a changé. -->
        <a class="join-stay" href={busy ? undefined : resolve('/')} aria-disabled={busy || undefined}>{t('join.stay', names)}</a>
      {:else if phase === 'uncertain'}
        <p role="status">{t('join.uncertain')}</p>
        <a class="button-link" href={resolve('/')}>{t('link.openApp')}</a>
      {:else if phase === 'joined'}
        <p role="status">{t('join.joined', names)}</p>
        <a class="button-link" href={resolve('/')}>{t('link.openApp')}</a>
      {:else}
        <p class="error" role="alert">{error}</p>
        {#if wrongAccount}
          <button type="button" class="secondary join-switch" onclick={switchAccount}>{t('join.otherAccount')}</button>
        {:else if canRetry}
          <button type="button" class="join-recheck" onclick={retry}>{t('app.retry')}</button>
        {:else}
          <a class="button-link" href={resolve('/')}>{t('link.openApp')}</a>
        {/if}
      {/if}
    </section>
  {/if}
</main>

<style>
  .join-intro { color: var(--muted); }
  .join-warning {
    margin-block: 1rem;
    padding: .9rem 1rem;
    border: 1px solid color-mix(in srgb, var(--error) 45%, var(--border));
    border-left-width: .3rem;
    border-radius: .5rem;
    background: color-mix(in srgb, var(--error) 6%, var(--surface));
  }
  .join-warning h2 { margin: 0 0 .4rem; font-size: 1rem; }
  .join-warning p { margin: 0 0 .5rem; }
  .join-warning a { color: var(--accent); font-weight: 600; }
  .join-form button[type='submit'] { width: 100%; }
  .join-stay { display: inline-block; margin-top: .9rem; color: var(--accent); }
  .join-stay[aria-disabled] { color: var(--muted); cursor: not-allowed; }
  .join-recheck { width: 100%; margin-top: 1rem; }
  .join-recheck[aria-disabled='true'] { opacity: .6; cursor: progress; }
  .join-switch { margin-top: 1rem; }
</style>
