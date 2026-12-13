<script lang="ts">
  import { onMount } from 'svelte';
  // Écrans hors accueil chargés à la demande (#117) : le premier affichage télécharge moins de code.
  import AppNav from '../lib/AppNav.svelte';
  import AccessForm from '../lib/AccessForm.svelte';
  import Commitments from '../lib/Commitments.svelte';
  import MonthSummary from '../lib/MonthSummary.svelte';
  import ScopeFilterControl, { scopeFilter } from '../lib/ScopeFilterControl.svelte';
  import { effectiveScope } from '../lib/scope';
  import PasswordForm from '../lib/PasswordForm.svelte';
  import SetupForm from '../lib/SetupForm.svelte';
  import ThemeMenu from '../lib/ThemeMenu.svelte';
  import LanguageMenu from '../lib/LanguageMenu.svelte';
  import HelpLink from '../lib/HelpLink.svelte';
  import { isLocale, locale, setLocale, t } from '../lib/i18n';
  import {
    ApiError, apiMessage, createApi, type Income, type Meta, type Session, type User,
  } from '../lib/api';
  import { returnHome, sectionFromHash, type Section } from '../lib/navigation';
  import { createExportSessions } from '../lib/download-export';
  import { readSession, saveSession } from '../lib/session';
  import { takeNotice } from '../lib/verification';
  import { readSkipped, saveSkipped } from '../lib/onboarding';
  import { readOverview, type Overview } from '../lib/overview';
  import GuidedTour from '../lib/GuidedTour.svelte';
  import { readTourDone, saveTourDone } from '../lib/tour';
  import '../app.css';

  let section = $state<Section>('accueil');
  let session = $state<Session | null>(null);
  // null tant que /meta n'a pas répondu. Le mode (0.4) dit quoi demander pour se connecter (#60).
  let demoDetails = $state(false);
  let meta = $state<Required<Pick<Meta, 'version' | 'mode' | 'signupOpen' | 'mailEnabled' | 'setupRequired' | 'iconLibrary' | 'demo'>> | null>(null);
  // Serveur sans mode : antérieur à la 0.4, possible depuis l'app mobile (#44).
  let serverTooOld = $state(false);
  let opening = $state(true);
  let openingError = $state('');
  let accessNotice = $state('');
  let overview = $state<Overview | null>(null);
  let loading = $state(false);
  let loadError = $state('');
  // Accueil d'un nouveau foyer (#104) : montré à la place du tableau de bord tant qu'il est utile.
  let onboarding = $state(false);
  // Visite guidée, juste après l'accueil d'un nouveau foyer (une fois par compte et par navigateur).
  let touring = $state(false);
  let loggingOut = $state(false);
  let logoutError = $state('');
  let nextRefresh = 0;
  let expiresTimer: ReturnType<typeof setTimeout> | undefined;
  const exportSessions = createExportSessions();

  function captureExportSession() {
    const captured = exportSessions.capture();
    return {
      signal: captured.signal,
      isActive: () => !loggingOut && captured.isActive(),
    };
  }

  function clearSession(notice = '') {
    clearTimeout(expiresTimer);
    exportSessions.setToken(null);
    saveSession(null);
    session = null;
    // Le filtre Tout / Perso / Pro (#131) ne passe pas d'un compte à l'autre.
    scopeFilter.set('all');
    section = returnHome(location);
    overview = null;
    onboarding = false;
    touring = false;
    loading = false;
    loadError = '';
    logoutError = '';
    accessNotice = notice;
  }

  function expireSession(token: string) {
    if (session?.token === token) clearSession(t('session.expired'));
  }

  let api = $derived.by(() => {
    const token = session?.token;
    return createApi({ token, onUnauthorized: () => token && expireSession(token) });
  });

  function scheduleExpiry(active: Session) {
    clearTimeout(expiresTimer);
    const delay = Date.parse(active.expiresAt) - Date.now();
    if (delay <= 0) {
      expireSession(active.token);
      return;
    }
    expiresTimer = setTimeout(() => scheduleExpiry(active), Math.min(delay, 2_147_483_647));
  }

  function startSession(active: Session) {
    // Langue du compte (#83) : elle l'emporte sur celle de l'appareil. Jamais choisie : on y
    // enregistre celle de l'appareil, pour que les mails partent dans la langue affichée.
    const accountLocale = active.user.locale;
    if (!meta?.demo && isLocale(accountLocale) && accountLocale !== locale()) {
      exportSessions.setToken(null);
      saveSession(active);
      setLocale(accountLocale);
      location.reload();
      return;
    }
    // Démo (#65) : compte partagé, la langue de l'appareil l'emporte et devient celle du compte.
    // Ailleurs, celle de l'appareil n'est enregistrée que si le compte n'en a jamais choisi.
    const saveDeviceLocale = meta?.demo
      ? accountLocale !== locale()
      : !accountLocale && !active.user.mustChangePassword;
    if (saveDeviceLocale) void createApi({ token: active.token }).updateMe({ locale: locale() }).catch(() => undefined);
    session = active;
    exportSessions.setToken(active.token);
    accessNotice = '';
    saveSession(active);
    scheduleExpiry(active);
    // Mot de passe provisoire : l'API refuse tout le reste tant qu'il n'est pas remplacé.
    if (!active.user.mustChangePassword) void loadOverview();
  }

  async function initialize() {
    opening = true;
    openingError = '';
    try {
      const answer = await createApi().meta();
      serverTooOld = !answer.mode;
      if (!answer.mode) return;
      meta = {
        version: answer.version ?? '',
        mode: answer.mode,
        signupOpen: answer.signupOpen,
        mailEnabled: answer.mailEnabled ?? false,
        setupRequired: answer.setupRequired ?? false,
        iconLibrary: answer.iconLibrary ?? false,
        demo: answer.demo ?? null,
      };
      if (meta.setupRequired) return;
      accessNotice ||= takeNotice();
      const stored = readSession();
      if (!stored) return;
      if (Date.parse(stored.expiresAt) <= Date.now()) {
        clearSession(t('session.expired'));
        return;
      }

      try {
        const user = await createApi({ token: stored.token }).me();
        startSession({ ...stored, user });
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.status === 401)) throw cause;
        clearSession(t('session.expired'));
      }
    } catch {
      openingError = t('app.unreachable');
    } finally {
      opening = false;
    }
  }

  /** `incomes` : revenus déjà demandés par l'écran Revenus, pour ne pas les lire deux fois. */
  async function loadOverview(incomes?: Promise<Income[]>) {
    const active = session;
    if (!active) return;
    const { token } = active;
    const refresh = ++nextRefresh;
    const isCurrent = () => session?.token === token && refresh === nextRefresh;
    loading = true;
    loadError = '';
    try {
      const account = { admin: active.user.role === 'admin', demo: !!meta?.demo, skipped: readSkipped(active.user.id) };
      const answer = await readOverview(api, account, incomes);
      if (isCurrent()) ({ overview, onboarding } = answer);
    } catch (cause) {
      if (isCurrent()) {
        loadError = apiMessage(cause, t('app.refreshFailed'));
      }
    } finally {
      if (isCurrent()) loading = false;
    }
  }

  // Terminé ou passé : retenu pour ce compte dans ce navigateur, puis le tableau de bord.
  function finishOnboarding() {
    if (session) saveSkipped(session.user.id);
    onboarding = false;
    touring = !!session && !readTourDone(session.user.id);
    void loadOverview();
  }

  function showSection(target: Section) {
    if (sectionFromHash(location.hash) !== target) location.hash = target;
  }

  function endTour() {
    if (session) saveTourDone(session.user.id);
    touring = false;
    showSection('accueil');
  }

  function onAccountChanged(user: User) {
    if (session?.user.id !== user.id) return;
    if (user.disabled) {
      clearSession(t('session.disabled'));
    } else {
      session = { ...session, user };
      saveSession(session);
    }
  }

  async function logout() {
    if (!session || loggingOut) return;
    loggingOut = true;
    exportSessions.cancel();
    logoutError = '';
    try {
      await api.logout();
      clearSession(t('session.loggedOut'));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        clearSession(t('session.loggedOut'));
      } else if (session) {
        logoutError = apiMessage(cause, t('session.logoutFailed'));
      }
    } finally {
      loggingOut = false;
    }
  }

  function followHash() {
    section = sectionFromHash(location.hash);
  }

  onMount(() => {
    followHash();
    addEventListener('hashchange', followHash);
    void initialize();
    return () => {
      clearTimeout(expiresTimer);
      exportSessions.setToken(null);
      removeEventListener('hashchange', followHash);
    };
  });
</script>

<svelte:head>
  <title>Kalende</title>
</svelte:head>

<!-- Écrans chargés à la demande (#117). Après une mise en ligne, les fichiers de l'ancienne version
     n'existent plus : l'écran ne se charge pas tant que la page n'est pas rechargée (#137). -->
{#snippet screenLoading()}
  <p role="status">{t('app.loading')}</p>
{/snippet}

{#snippet screenFailed()}
  <div class="load-error">
    <p class="error" role="alert">{t('app.screenFailed')}</p>
    <button type="button" class="secondary" onclick={() => location.reload()}>{t('app.reload')}</button>
  </div>
{/snippet}

<header class="site-header">
  <div class="shell header-inner">
    <!-- Le nom « Kalende » ramène à l'accueil de l'app, pas à kalende.fr. -->
    <!-- Même marque que la landing (revue UX du 09/12) : un carnet au liseré bleu, puis le nom. -->
    <a class="wordmark" href="#accueil"><span class="brand-mark" aria-hidden="true"></span>Kalende</a>
    <div class="header-actions">
      <HelpLink />
      <LanguageMenu api={session && !session.user.mustChangePassword ? api : undefined} {onAccountChanged} />
      <ThemeMenu />
      {#if session}
        <!-- Sur téléphone, icône seule (le texte reste lu par les lecteurs d'écran) : la place va au « ? ». -->
        <button class="secondary logout-button" type="button" disabled={loggingOut} onclick={logout} title={t('header.logout')}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path d="M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10M14 8l4 4-4 4M18 12H9" />
          </svg>
          <span class="logout-text">{loggingOut ? t('header.loggingOut') : t('header.logout')}</span>
        </button>
      {/if}
    </div>
  </div>
</header>

{#if meta?.demo}
  <!-- Démo (#65) : rappel permanent que le compte est public et les données fictives. -->
  <!-- Version courte sur une ligne (revue UX du 09/12) ; le détail s'ouvre à la demande. -->
  <div class="demo-banner" role="note">
    <p><strong>{t('demo.badge')}</strong> {t('demo.short')}
      <button type="button" class="text-button demo-more" aria-expanded={demoDetails} aria-controls="demo-details"
        onclick={() => (demoDetails = !demoDetails)}>{demoDetails ? t('demo.less') : t('demo.more')}</button></p>
    <p id="demo-details" hidden={!demoDetails}>{t('demo.banner')}</p>
  </div>
{/if}

<main class="shell" class:with-nav={!!session && !session.user.mustChangePassword}>
  {#if opening}
    <p role="status">{t('app.loading')}</p>
  {:else if openingError}
    <p class="error" role="alert">{openingError}</p>
    <div class="actions">
      <button type="button" onclick={initialize}>{t('app.retry')}</button>
    </div>
  {:else if serverTooOld}
    <section class="access-panel" aria-labelledby="old-server-title">
      <h1 id="old-server-title" class="access-title">{t('app.oldServer.title')}</h1>
      <p class="access-note" role="alert">{t('app.oldServer.text')}</p>
      <div class="actions">
        <button type="button" onclick={initialize}>{t('app.retry')}</button>
      </div>
    </section>
  {:else if meta?.setupRequired}
    <SetupForm mailEnabled={meta.mailEnabled} onSession={(active) => { if (meta) meta = { ...meta, setupRequired: false }; startSession(active); }} />
  {:else if session?.user.mustChangePassword}
    <section class="access-panel" aria-labelledby="forced-title">
      <h1 id="forced-title" class="access-title">{t('app.forcedPassword.title')}</h1>
      <p class="access-note">{t('app.forcedPassword.text')}</p>
      <PasswordForm {api} forced labelledby="forced-title"
        onChanged={() => clearSession(t('session.passwordSaved'))} />
    </section>
  {:else if session && meta}
    <div class="app-layout">
      <AppNav current={section} household={overview?.household.name ?? t('app.defaultHousehold')} />
      <div class="app-content">
        <!-- Sur ordinateur, le nom se lit en haut du menu ; le titre reste pour les lecteurs d'écran. -->
        <h1 class="household-title">{overview?.household.name ?? t('app.defaultHousehold')}</h1>
        {#if logoutError}<p class="error" role="alert">{logoutError}</p>{/if}
        {#if section === 'parametres'}
          {#await import('../lib/Settings.svelte')}
            {@render screenLoading()}
          {:then { default: Settings }}
            <Settings {api} user={session.user} mode={meta.mode} mailEnabled={meta.mailEnabled} demo={!!meta.demo}
              version={meta.version}
              exportSession={captureExportSession}
              {onAccountChanged}
              onPasswordChanged={() => clearSession(t('session.passwordChanged'))}
              householdName={overview?.household.name ?? ''} onPurged={loadOverview}
              proEnabled={overview?.household.proEnabled ?? false} onProChanged={loadOverview}
              onAccountDeleted={(householdToo) => clearSession(t(householdToo ? 'session.householdDeleted' : 'session.accountDeleted'))} />
          {:catch}
            {@render screenFailed()}
          {/await}
        {:else if section === 'calendrier' && overview}
          {#await import('../lib/Calendar.svelte')}
            {@render screenLoading()}
          {:then { default: Calendar }}
            <Calendar {api} today={overview.today} proEnabled={overview.household.proEnabled ?? false} />
          {:catch}
            {@render screenFailed()}
          {/await}
        {:else if section === 'bilan' && overview}
          {#await import('../lib/Annual.svelte')}
            {@render screenLoading()}
          {:then { default: Annual }}
            <Annual {api} today={overview.today} proEnabled={overview.household.proEnabled ?? false} />
          {:catch}
            {@render screenFailed()}
          {/await}
        {:else if section === 'revenus' && overview}
          {#await import('../lib/Incomes.svelte')}
            {@render screenLoading()}
          {:then { default: Incomes }}
            <Incomes {api} admin={session.user.role === 'admin'} userId={session.user.id} currency={overview.household.currency}
              today={overview.today} onSaved={loadOverview} proEnabled={overview.household.proEnabled ?? false} />
          {:catch}
            {@render screenFailed()}
          {/await}
        {:else}
          {#if loadError}
            <div class="load-error">
              <p class="error" role="alert">{loadError}</p>
              <button type="button" class="secondary" onclick={() => loadOverview()}>{t('app.retry')}</button>
            </div>
          {/if}
          {#if loading}<p role="status">{t('app.refreshing')}</p>{/if}
          {#if overview && onboarding}
            {#await import('../lib/Onboarding.svelte')}
              {@render screenLoading()}
            {:then { default: Onboarding }}
              <Onboarding {api} household={overview.household.name} displayName={session.user.displayName}
                onFinish={finishOnboarding} />
            {:catch}
              {@render screenFailed()}
            {/await}
          {:else if overview}
            {@const proEnabled = overview.household.proEnabled ?? false}
            {@const scope = effectiveScope(scopeFilter.value, proEnabled)}
            {#if proEnabled}<ScopeFilterControl name="scope-home" />{/if}
            <div class="dashboard">
              <MonthSummary {api} household={overview.household} month={overview.month} {scope}
                admin={session.user.role === 'admin'} onSaved={loadOverview} startDates={overview.startDates} />
              <Commitments {api} admin={session.user.role === 'admin'} commitments={overview.commitments} currency={overview.household.currency}
                {proEnabled} {scope}
                today={overview.today} onSaved={loadOverview} iconLibrary={meta.iconLibrary} demo={!!meta.demo} />
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {:else if meta}
    {#if accessNotice}<p class="access-panel" role="status">{accessNotice}</p>{/if}
    <AccessForm {meta} onSession={startSession} />
  {/if}
  {#if touring && session && overview}
    <GuidedTour onNavigate={showSection} onClose={endTour} />
  {/if}
</main>
