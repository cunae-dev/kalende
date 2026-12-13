<script lang="ts">
  // Mon compte (#60) : nom affiché, pseudo (chez soi), adresse et sa confirmation.
  // Changer le pseudo ou l'adresse demande le mot de passe actuel.
  import { tick } from 'svelte';
  import FieldFeedback from './FieldFeedback.svelte';
  import { apiMessage, type AccountChanges, type KalendeApi, type Mode, type User } from './api';
  import { fieldAttributes, formValue, getFieldErrors, type FieldErrors } from './field-errors';
  import { usernamePattern } from './identifier';
  import { t } from './i18n';

  let { api, user, mode, mailEnabled, onAccountChanged, demo = false }: {
    api: KalendeApi;
    /** Démo (#65) : compte partagé, rien à modifier ici. */
    demo?: boolean;
    user: User;
    mode: Mode;
    mailEnabled: boolean;
    onAccountChanged: (user: User) => void;
  } = $props();

  const service = $derived(mode === 'multi');
  // Sur le service sans mails, l'adresse (l'identifiant) ne peut pas être confirmée, donc pas changée.
  const emailEditable = $derived(!service || mailEnabled);
  const canConfirm = $derived(mailEnabled && (!!user.pendingEmail || (!!user.email && !user.emailVerified)));

  let editing = $state(false);
  let busy = $state(false);
  let error = $state('');
  let status = $state('');
  let fieldErrors = $state<FieldErrors>(new Map());
  let form = $state<HTMLFormElement>();
  let opener = $state<HTMLButtonElement>();

  async function open() {
    editing = true;
    error = '';
    status = '';
    fieldErrors = new Map();
    await tick();
    form?.querySelector('input')?.focus();
  }

  async function close() {
    editing = false;
    await tick();
    opener?.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    const changes: AccountChanges = {};
    const displayName = formValue(fields, 'displayName');
    if (displayName !== user.displayName) changes.displayName = displayName;
    if (!service) {
      const username = formValue(fields, 'username');
      if (username !== user.username) changes.username = username;
    }
    if (emailEditable) {
      const email = formValue(fields, 'email');
      const current = user.pendingEmail ?? user.email ?? '';
      if (email.toLowerCase() !== current.toLowerCase()) changes.email = email || null;
    }
    if (Object.keys(changes).length === 0) {
      await close();
      return;
    }
    if (changes.username !== undefined || changes.email !== undefined) {
      changes.currentPassword = String(fields.get('currentPassword') ?? '');
    }
    busy = true;
    error = '';
    fieldErrors = new Map();
    try {
      const updated = await api.updateMe(changes);
      onAccountChanged(updated);
      status = updated.pendingEmail && changes.email
        ? t('me.pendingSent', { email: updated.pendingEmail })
        : t('acc.updated');
      await close();
    } catch (cause) {
      fieldErrors = getFieldErrors(cause);
      error = apiMessage(cause, t('me.saveFailed'));
    } finally {
      busy = false;
    }
  }

  async function resend() {
    if (busy) return;
    busy = true;
    error = '';
    status = '';
    try {
      await api.sendEmailConfirmation();
      status = t('me.linkSent', { email: user.pendingEmail ?? user.email ?? '' });
    } catch (cause) {
      error = apiMessage(cause, t('me.linkFailed'));
    } finally {
      busy = false;
    }
  }
</script>

{#if editing}
  <form class="stack" aria-labelledby="account-title" onsubmit={save} bind:this={form}>
    <fieldset class="stack" disabled={busy}>
      <label>
        {t('acc.displayName')}
        <input name="displayName" value={user.displayName} maxlength="100" required
          {...fieldAttributes(fieldErrors, 'displayName', 'me')} />
        <FieldFeedback errors={fieldErrors} field="displayName" prefix="me" />
      </label>
      {#if !service}
        <label>
          {t('acc.username')}
          <input name="username" value={user.username ?? ''} autocomplete="username" autocapitalize="none" spellcheck="false"
            minlength="3" maxlength="50" pattern={usernamePattern} required {...fieldAttributes(fieldErrors, 'username', 'me')} />
          <FieldFeedback errors={fieldErrors} field="username" prefix="me" />
        </label>
      {/if}
      {#if emailEditable}
        <label>
          <span>{t('acc.email')}{#if !service}<span class="optional">{t('common.optional')}</span>{/if}</span>
          <input type="email" name="email" value={user.pendingEmail ?? user.email ?? ''} autocomplete="email" autocapitalize="none"
            spellcheck="false" maxlength="254" required={service} aria-describedby="me-email-hint"
            {...fieldAttributes(fieldErrors, 'email', 'me')} />
          <FieldFeedback errors={fieldErrors} field="email" prefix="me" />
        </label>
        <small id="me-email-hint">
          {mailEnabled
            ? t('me.emailHint.mail')
            : t('me.emailHint.noMail')}
        </small>
      {/if}
      <label>
        {t('password.current')}
        <input type="password" name="currentPassword" autocomplete="current-password" maxlength="200"
          aria-describedby="me-password-hint" {...fieldAttributes(fieldErrors, 'currentPassword', 'me')} />
        <FieldFeedback errors={fieldErrors} field="currentPassword" prefix="me" />
      </label>
      <small id="me-password-hint">{service ? t('me.passwordHint.service') : t('me.passwordHint.home')}</small>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="submit">{busy ? t('common.saving') : t('common.save')}</button>
        <button type="button" class="secondary" onclick={close}>{t('common.cancel')}</button>
      </div>
    </fieldset>
  </form>
{:else}
  <dl class="account-facts">
    <div><dt>{t('acc.displayName')}</dt><dd>{user.displayName}</dd></div>
    {#if !service}<div><dt>{t('acc.username')}</dt><dd>{user.username}</dd></div>{/if}
    <div>
      <dt>{t('acc.email')}</dt>
      <dd>
        {user.email ?? t('sub.categoryNone')}
        {#if user.email && !user.emailVerified}<span class="state-note">{t('me.unconfirmed')}</span>{/if}
      </dd>
    </div>
    {#if user.pendingEmail}
      <div><dt>{t('me.newEmail')}</dt><dd>{user.pendingEmail} <span class="state-note">{t('me.toConfirm')}</span></dd></div>
    {/if}
  </dl>
  {#if demo}
    <p class="empty-note">{t('demo.accountLocked')}</p>
  {:else if service && !mailEnabled}
    <p class="empty-note">{t('me.emailLocked')}</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if !demo}<div class="actions">
    <button type="button" class="secondary" bind:this={opener} onclick={open}>{t('me.edit')}</button>
    {#if canConfirm}
      <button type="button" class="text-button" disabled={busy} onclick={resend}>{t('me.resend')}</button>
    {/if}
  </div>{/if}
{/if}
<p role="status">{status}</p>
