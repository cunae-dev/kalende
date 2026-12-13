<script lang="ts">
  import { locale, t } from './i18n';
  import { PASSWORD_MIN_LENGTH } from './password';
  // Premier lancement chez soi (#59) : crée le foyer et le compte admin, protégé par le code
  // d'installation écrit dans le journal du serveur (ou KALENDE_SETUP_CODE). Aucun mail nécessaire.
  import FieldFeedback from './FieldFeedback.svelte';
  import { apiMessage, createApi, type Session } from './api';
  import { fieldAttributes, formValue, getFieldErrors, type FieldErrors } from './field-errors';
  import { adminEmailNote, usernamePattern } from './identifier';

  let { mailEnabled, onSession }: { mailEnabled: boolean; onSession: (session: Session) => void } = $props();

  const api = createApi();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let busy = $state(false);
  let error = $state('');
  let fieldErrors = $state<FieldErrors>(new Map());

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const email = formValue(fields, 'email');
    busy = true;
    error = '';
    fieldErrors = new Map();
    try {
      onSession(await api.setup({
        code: formValue(fields, 'code'),
        displayName: formValue(fields, 'displayName'),
        username: formValue(fields, 'username'),
        ...(email ? { email } : {}),
        password: String(fields.get('password') ?? ''),
        householdName: formValue(fields, 'householdName'),
        currency: formValue(fields, 'currency').toUpperCase(),
        timezone: formValue(fields, 'timezone'),
        locale: locale(),
      }));
    } catch (cause) {
      fieldErrors = getFieldErrors(cause);
      error = apiMessage(cause, t('app.unreachable'));
      if (fieldErrors.size === 0) (form.elements.namedItem('password') as HTMLInputElement | null)?.select();
    } finally {
      busy = false;
    }
  }
</script>

<section class="access-panel" aria-labelledby="setup-title">
  <h1 id="setup-title" class="access-title">{t('setup.title')}</h1>
  <p class="access-note">
    {t('setup.intro')}
  </p>
  <form class="stack" onsubmit={submit}>
    <fieldset disabled={busy} class="stack">
      <label>
        {t('setup.code')}
        <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="200" required
          aria-describedby="setup-code-hint" {...fieldAttributes(fieldErrors, 'code', 'setup')} />
        <FieldFeedback errors={fieldErrors} field="code" prefix="setup" />
      </label>
      <small id="setup-code-hint">
        {t('setup.codeHint')}
      </small>
      <label>
        {t('signup.displayName')}
        <input name="displayName" autocomplete="given-name" maxlength="100" required
          {...fieldAttributes(fieldErrors, 'displayName', 'setup')} />
        <FieldFeedback errors={fieldErrors} field="displayName" prefix="setup" />
      </label>
      <label>
        {t('acc.username')}
        <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="50"
          pattern={usernamePattern} required aria-describedby="setup-username-hint"
          {...fieldAttributes(fieldErrors, 'username', 'setup')} />
        <FieldFeedback errors={fieldErrors} field="username" prefix="setup" />
      </label>
      <small id="setup-username-hint">{t('setup.usernameHint')}</small>
      <label>
        {t('login.password')}
        <input type="password" name="password" autocomplete="new-password" minlength={PASSWORD_MIN_LENGTH} maxlength="200" required
          aria-describedby="setup-password-hint" {...fieldAttributes(fieldErrors, 'password', 'setup')} />
        <FieldFeedback errors={fieldErrors} field="password" prefix="setup" />
      </label>
      <small id="setup-password-hint">{t('password.hint')}</small>
      <label>
        <span>{t('acc.email')}<span class="optional">{t('common.optional')}</span></span>
        <input type="email" name="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254"
          aria-describedby="setup-email-hint" {...fieldAttributes(fieldErrors, 'email', 'setup')} />
        <FieldFeedback errors={fieldErrors} field="email" prefix="setup" />
      </label>
      <small id="setup-email-hint">{adminEmailNote(mailEnabled)}</small>
      <label>
        {t('signup.household')}
        <input name="householdName" maxlength="100" required {...fieldAttributes(fieldErrors, 'householdName', 'setup')} />
        <FieldFeedback errors={fieldErrors} field="householdName" prefix="setup" />
      </label>
      <div class="field-pair">
        <label>
          {t('currency.label')}
          <input name="currency" value="EUR" pattern={'[A-Za-z]{3}'} maxlength="3" autocapitalize="characters" required
            {...fieldAttributes(fieldErrors, 'currency', 'setup')} />
          <FieldFeedback errors={fieldErrors} field="currency" prefix="setup" />
        </label>
        <label>
          {t('signup.timezone')}
          <input name="timezone" value={timezone} placeholder="Europe/Paris" required
            {...fieldAttributes(fieldErrors, 'timezone', 'setup')} />
          <FieldFeedback errors={fieldErrors} field="timezone" prefix="setup" />
        </label>
      </div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button type="submit">{busy ? t('setup.busy') : t('setup.submit')}</button>
    </fieldset>
  </form>
</section>
