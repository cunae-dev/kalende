<script lang="ts">
  import { tick } from 'svelte';
  import FieldFeedback from './FieldFeedback.svelte';
  import { fieldAttributes, formValue, getFieldErrors, type FieldErrors } from './field-errors';
  import { ApiError, apiMessage, createApi, type Meta, type Session } from './api';
  import { identifierKind } from './identifier';
  import { extractCode } from './verification';
  import { locale, t } from './i18n';
  import { PASSWORD_MIN_LENGTH } from './password';

  // meta vient de GET /meta (0.4) : le mode dit quoi demander pour se connecter (#60).
  let { meta, onSession }: {
    meta: Required<Pick<Meta, 'mode' | 'signupOpen' | 'mailEnabled' | 'demo'>>;
    onSession: (session: Session) => void;
  } = $props();

  // Service : adresse seule, inscription possible. Chez soi : pseudo, et adresse si SMTP ; pas d'inscription.
  const service = $derived(meta.mode === 'multi');
  const signupOpen = $derived(service && meta.signupOpen);
  // Démo (#65) : identifiants publics préremplis, ni inscription ni mot de passe oublié.
  const demo = $derived(meta.demo);
  const kind = $derived(identifierKind(meta.mode, meta.mailEnabled));

  type View = 'login' | 'signup' | 'code' | 'forgot' | 'forgot-sent';

  const api = createApi();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  let view = $state<View>('login');
  let busy = $state(false);
  let error = $state('');
  let info = $state('');
  let fieldErrors = $state<FieldErrors>(new Map());
  let email = $state('');
  // Ce qui sert à se connecter : adresse (service) ou pseudo, voire adresse (chez soi).
  // svelte-ignore state_referenced_locally
  let identifier = $state(meta.demo?.identifier ?? '');
  // svelte-ignore state_referenced_locally
  let password = $state(meta.demo?.password ?? '');
  const clearPassword = () => { password = demo?.password ?? ''; };
  let code = $state('');
  // Mot de passe redemandé avec le code (#75) : repris de l'inscription ou de la connexion.
  let codePassword = $state('');
  // Pourquoi on arrive sur la saisie du code : après l'inscription, ou après un refus de connexion.
  let codeReason = $state<'signup' | 'login'>('signup');
  let panel = $state<HTMLElement>();

  async function show(next: View) {
    view = next;
    error = '';
    info = '';
    fieldErrors = new Map();
    clearPassword();
    await tick();
    panel?.querySelector<HTMLElement>('h1[tabindex], input')?.focus();
  }

  function fail(cause: unknown, fallback = t('app.unreachable')) {
    fieldErrors = getFieldErrors(cause);
    error = apiMessage(cause, fallback);
  }

  async function login(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    fieldErrors = new Map();
    try {
      onSession(await api.login({ identifier: identifier.trim(), password }));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 403 && cause.code === 'email_not_verified') {
        // Inscription en attente (service) : l'identifiant est l'adresse à valider.
        email = identifier.trim();
        codeReason = 'login';
        codePassword = password;
        await show('code');
      } else if (cause instanceof ApiError && cause.status === 401) {
        error = kind.wrong;
      } else {
        fail(cause);
      }
    } finally {
      busy = false;
      clearPassword();
    }
  }

  async function signup(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !signupOpen) return;
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    busy = true;
    error = '';
    fieldErrors = new Map();
    try {
      await api.signup({
        email: email.trim(),
        password,
        displayName: formValue(fields, 'displayName'),
        householdName: formValue(fields, 'householdName'),
        currency: formValue(fields, 'currency').toUpperCase(),
        timezone: formValue(fields, 'timezone'),
        locale: locale(),
      });
      codeReason = 'signup';
      codePassword = password;
      await show('code');
    } catch (cause) {
      fail(cause);
    } finally {
      busy = false;
      password = '';
    }
  }

  async function verify(event?: SubmitEvent) {
    event?.preventDefault();
    if (busy || code.length !== 6 || codePassword === '') return;
    busy = true;
    error = '';
    info = '';
    try {
      onSession(await api.verifyCode(email.trim(), code, codePassword));
    } catch (cause) {
      code = '';
      fail(cause);
    } finally {
      busy = false;
    }
  }

  function onCodeInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    code = extractCode(input.value);
    input.value = code;
    // Code collé en entier, ou sixième chiffre saisi : validation sans autre geste.
    if (code.length === 6) void verify();
  }

  async function resend() {
    if (busy) return;
    busy = true;
    error = '';
    info = '';
    try {
      await api.resendVerification(email.trim());
      info = t('login.resent', { email: email.trim() });
    } catch (cause) {
      fail(cause);
    } finally {
      busy = false;
    }
  }

  async function forgot(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    fieldErrors = new Map();
    try {
      await api.forgotPassword(identifier.trim());
      await show('forgot-sent');
    } catch (cause) {
      fail(cause);
    } finally {
      busy = false;
    }
  }
</script>

<section class="access-panel" aria-labelledby="access-title" bind:this={panel}>
  {#if (view === 'login' || view === 'signup') && signupOpen && !demo}
    <!-- Sélecteur seulement si l'inscription est ouverte (#109) ; ses noms
         ne reprennent pas « Se connecter », réservé au bouton d'envoi. -->
    <h1 id="access-title" class="visually-hidden">{view === 'login' ? t('login.title') : t('login.signupTitle')}</h1>
    <div class="access-switch" role="group" aria-label={t('login.switch')}>
      <button type="button" aria-pressed={view === 'login'} onclick={() => show('login')}>{t('login.tabLogin')}</button>
      <button type="button" aria-pressed={view === 'signup'} onclick={() => show('signup')}>{t('login.tabSignup')}</button>
    </div>
  {:else if view === 'login'}
    <h1 id="access-title" class="access-title">{demo ? t('demo.loginTitle') : t('login.title')}</h1>
  {/if}
  {#if view === 'login' && demo}<p class="access-note">{t('demo.loginNote')}</p>{/if}

  {#if view === 'login'}
    <form class="stack" onsubmit={login}>
      <fieldset disabled={busy} class="stack">
        <label>
          {kind.label}
          <input type={kind.type} name="identifier" bind:value={identifier} autocomplete="username" autocapitalize="none"
            spellcheck="false" maxlength="254" required {...fieldAttributes(fieldErrors, 'identifier', 'access')} />
          <FieldFeedback errors={fieldErrors} field="identifier" prefix="access" />
        </label>
        <label>
          {t('login.password')}
          <input type="password" name="password" bind:value={password} autocomplete="current-password" required
            {...fieldAttributes(fieldErrors, 'password', 'access')} />
          <FieldFeedback errors={fieldErrors} field="password" prefix="access" />
        </label>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <button type="submit">{busy ? t('login.busy') : t('login.submit')}</button>
        {#if demo}
          <!-- Démo : pas de mot de passe oublié, le compte est partagé. -->
        {:else if meta.mailEnabled}
          <button type="button" class="text-button" onclick={() => show('forgot')}>{t('login.forgotLink')}</button>
        {:else if !service}
          <small>{t('login.forgotHome')}</small>
        {/if}
        {#if service && !signupOpen && !demo}
          <!-- Inscription fermée (#109) : dit simplement, sans bouton qui mène à un cul-de-sac. -->
          <small>{t('login.signupClosedNote')}</small>
        {/if}
      </fieldset>
    </form>
  {:else if view === 'signup'}
    {#if !signupOpen}
      <p class="access-note" role="status">{t('login.signupClosed')}</p>
    {:else}
      <form class="stack" onsubmit={signup}>
        <fieldset disabled={busy} class="stack">
          <label>
            {t('signup.displayName')}
            <input name="displayName" autocomplete="given-name" maxlength="100" required
              {...fieldAttributes(fieldErrors, 'displayName', 'access')} />
            <FieldFeedback errors={fieldErrors} field="displayName" prefix="access" />
          </label>
          <label>
            {t('acc.email')}
            <input type="email" name="email" bind:value={email} autocomplete="email" autocapitalize="none" spellcheck="false"
              maxlength="254" required {...fieldAttributes(fieldErrors, 'email', 'access')} />
            <FieldFeedback errors={fieldErrors} field="email" prefix="access" />
          </label>
          <label>
            {t('login.password')}
            <input type="password" name="password" bind:value={password} autocomplete="new-password" minlength={PASSWORD_MIN_LENGTH} maxlength="200"
              required aria-describedby="signup-password-hint" {...fieldAttributes(fieldErrors, 'password', 'access')} />
            <FieldFeedback errors={fieldErrors} field="password" prefix="access" />
          </label>
          <small id="signup-password-hint">{t('password.hint')}</small>
          <label>
            {t('signup.household')}
            <input name="householdName" maxlength="100" required {...fieldAttributes(fieldErrors, 'householdName', 'access')} />
            <FieldFeedback errors={fieldErrors} field="householdName" prefix="access" />
          </label>
          <div class="field-pair">
            <label>
              {t('currency.label')}
              <input name="currency" value="EUR" pattern={'[A-Za-z]{3}'} maxlength="3" autocapitalize="characters" required
                {...fieldAttributes(fieldErrors, 'currency', 'access')} />
              <FieldFeedback errors={fieldErrors} field="currency" prefix="access" />
            </label>
            <label>
              {t('signup.timezone')}
              <input name="timezone" value={timezone} placeholder="Europe/Paris" required
                {...fieldAttributes(fieldErrors, 'timezone', 'access')} />
              <FieldFeedback errors={fieldErrors} field="timezone" prefix="access" />
            </label>
          </div>
          <small>{t('signup.adminHint')}</small>
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <button type="submit">{busy ? t('signup.busy') : t('signup.submit')}</button>
        </fieldset>
      </form>
    {/if}
  {:else if view === 'code'}
    <h1 id="access-title" tabindex="-1">{t('code.title')}</h1>
    <p class="access-note">
      {codeReason === 'login'
        ? t('code.notVerified')
        : t('code.sent', { email: email.trim() })}
    </p>
    <form class="stack" onsubmit={verify}>
      <fieldset disabled={busy} class="stack">
        <label>
          {t('code.label')}
          <input class="code-input" name="code" value={code} oninput={onCodeInput} inputmode="numeric"
            autocomplete="one-time-code" pattern={'[0-9]{6}'} required aria-describedby="code-hint" />
        </label>
        <small id="code-hint">{t('code.hint')}</small>
        <label>
          {t('login.password')}
          <input type="password" name="password" bind:value={codePassword} autocomplete="current-password" required />
        </label>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        {#if info}<p role="status">{info}</p>{/if}
        <button type="submit" disabled={code.length !== 6 || codePassword === ''}>{busy ? t('code.busy') : t('code.submit')}</button>
        <div class="actions">
          <button type="button" class="secondary" onclick={resend}>{t('code.resend')}</button>
          <button type="button" class="text-button" onclick={() => show('login')}>{t('code.changeEmail')}</button>
        </div>
      </fieldset>
    </form>
  {:else if view === 'forgot'}
    <div class="access-view">
      <div class="access-head">
        <span class="access-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </span>
        <h1 id="access-title" tabindex="-1">{t('forgot.title')}</h1>
        <p class="access-note">
          {service ? t('forgot.intro.service') : t('forgot.intro.home')}
        </p>
      </div>
      <form class="stack" onsubmit={forgot}>
        <fieldset disabled={busy} class="stack">
          <label>
            {kind.label}
            <input type={kind.type} name="identifier" bind:value={identifier} autocomplete="username" autocapitalize="none"
              spellcheck="false" maxlength="254" required {...fieldAttributes(fieldErrors, 'identifier', 'access')} />
            <FieldFeedback errors={fieldErrors} field="identifier" prefix="access" />
          </label>
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <button type="submit">{busy ? t('forgot.busy') : t('forgot.submit')}</button>
          <button type="button" class="text-button access-back" onclick={() => show('login')}>{t('forgot.back')}</button>
        </fieldset>
      </form>
    </div>
  {:else}
    <div class="access-state access-view">
      <span class="access-mark ok" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 7l9 6 9-6" />
        </svg>
      </span>
      <h1 id="access-title" tabindex="-1">{t('forgot.sentTitle')}</h1>
      <p class="access-note" role="status">
        {t('forgot.sent', { identifier: identifier.trim() })}
      </p>
      <button type="button" class="secondary access-full" onclick={() => show('login')}>{t('forgot.back')}</button>
    </div>
  {/if}
</section>
