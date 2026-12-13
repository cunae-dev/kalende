<script lang="ts">
  // Membres du foyer (admin, #60). Les façons d'ajouter un membre viennent de l'API
  // (memberAccess) : invitation par mail si l'envoi est réglé ; chez soi, mot de passe provisoire.
  import { onMount, tick } from 'svelte';
  import { apiMessage, type KalendeApi, type MemberAccess, type Mode, type User } from './api';
  import FieldFeedback from './FieldFeedback.svelte';
  import { fieldAttributes, formValue, getFieldErrors, type FieldErrors } from './field-errors';
  import { adminEmailNote, usernamePattern } from './identifier';
  import { t, type MessageKey } from './i18n';

  let { api, mode, mailEnabled, currentUserId, onAccountChanged }: {
    api: KalendeApi;
    mode: Mode;
    mailEnabled: boolean;
    currentUserId: string;
    onAccountChanged: (user: User) => void;
  } = $props();

  const accessLabels: Record<MemberAccess, MessageKey> = {
    temporary_password: 'acc.access.temporary',
    invitation: 'acc.access.invitation',
  };

  const service = $derived(mode === 'multi');
  let users = $state<User[]>([]);
  let memberAccess = $state<MemberAccess[] | null>(null);
  let loading = $state(false);
  let usersError = $state('');
  let formOpen = $state(false);
  let editing = $state<User | null>(null);
  let access = $state<MemberAccess>('temporary_password');
  // Adresse en cours de saisie : la note sur sa confirmation n'apparaît qu'avec une adresse (#72).
  let memberEmail = $state('');
  // Pseudo saisi : gardé si l'admin passe d'un mode d'ajout à l'autre (le champ est recréé).
  let memberUsername = $state('');
  let accountBusy = $state(false);
  let accountError = $state('');
  let accountFields = $state<FieldErrors>(new Map());
  let accountStatus = $state('');
  // Mot de passe provisoire : montré une seule fois, jusqu'à ce que l'admin le masque.
  let secret = $state<{ name: string; login: string; password: string } | null>(null);
  let copied = $state(false);
  // Deux temps avant de remplacer le mot de passe d'un membre : il perd l'accès avec l'ancien.
  let confirmReset = $state(false);
  let accountForm = $state<HTMLFormElement>();
  let secretBox = $state<HTMLElement>();
  let accountOpener: HTMLElement | undefined;

  async function loadUsers() {
    loading = true;
    usersError = '';
    try {
      const [list, household] = await Promise.all([api.users(), api.household()]);
      users = list.filter((user): user is User => 'role' in user);
      memberAccess = household.memberAccess ?? [];
      if (!memberAccess.includes(access)) access = memberAccess[0] ?? 'temporary_password';
    } catch (cause) {
      usersError = apiMessage(cause, t('acc.loadFailed'));
    } finally {
      loading = false;
    }
  }

  async function openAccount(event: MouseEvent, user: User | null) {
    accountOpener = event.currentTarget as HTMLElement;
    editing = user;
    memberEmail = '';
    memberUsername = user?.username ?? '';
    confirmReset = false;
    formOpen = true;
    accountError = '';
    accountStatus = '';
    accountFields = new Map();
    await tick();
    accountForm?.querySelector('input')?.focus();
  }

  async function closeAccount() {
    formOpen = false;
    await tick();
    accountOpener?.focus();
  }

  async function showSecret(name: string, login: string, password: string) {
    secret = { name, login, password };
    copied = false;
    await tick();
    secretBox?.focus();
  }

  async function saveAccount(event: SubmitEvent) {
    event.preventDefault();
    if (accountBusy) return;
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    const displayName = formValue(fields, 'displayName');
    const role = formValue(fields, 'role') as User['role'];
    accountBusy = true;
    accountError = '';
    accountFields = new Map();
    try {
      if (editing) {
        const username = service ? undefined : formValue(fields, 'username');
        onAccountChanged(await api.updateUser(editing.id, {
          displayName, role, disabled: fields.has('disabled'),
          ...(username && username !== editing.username ? { username } : {}),
        }));
        accountStatus = t('acc.updated');
      } else if (access === 'invitation') {
        // 202 identique dans tous les cas : l'API ne dit pas si l'adresse a déjà un compte ailleurs.
        const email = formValue(fields, 'email');
        await api.addMember({ access, email, displayName, role });
        accountStatus = t('acc.invited', { email });
      } else {
        const username = formValue(fields, 'username');
        const email = formValue(fields, 'email');
        const created = await api.addMember({ access, username, displayName, role, ...(email ? { email } : {}) });
        if ('temporaryPassword' in created) await showSecret(displayName, username, created.temporaryPassword);
      }
      formOpen = false;
      await loadUsers();
    } catch (cause) {
      accountFields = getFieldErrors(cause);
      accountError = apiMessage(cause, t('acc.saveFailed'));
    } finally {
      accountBusy = false;
      if (!formOpen && !secret) {
        await tick();
        accountOpener?.focus();
      }
    }
  }

  async function resetPassword(user: User) {
    if (accountBusy) return;
    accountBusy = true;
    accountError = '';
    try {
      const { temporaryPassword } = await api.temporaryPassword(user.id);
      formOpen = false;
      await showSecret(user.displayName, user.username ?? '', temporaryPassword);
      await loadUsers();
    } catch (cause) {
      accountError = apiMessage(cause, t('acc.resetFailed'));
    } finally {
      accountBusy = false;
    }
  }

  async function copySecret() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret.password);
      copied = true;
    } catch {
      copied = false;
    }
  }

  async function hideSecret() {
    secret = null;
    await tick();
    accountOpener?.focus();
  }

  function describe(user: User) {
    const parts = [];
    if (!service && user.username) parts.push(`@${user.username}`);
    const address = user.email ?? user.pendingEmail;
    if (address) parts.push(address);
    parts.push(user.role === 'admin' ? t('acc.role.admin') : t('acc.role.user'));
    if (!user.passwordSet) parts.push(t('acc.pending'));
    else if (user.mustChangePassword) parts.push(t('acc.mustChange'));
    if (user.disabled) parts.push(t('acc.disabledShort'));
    return parts.join(' · ');
  }

  onMount(() => { void loadUsers(); });
</script>

<section class="settings-panel members-panel" aria-labelledby="accounts-title">
  <div class="section-heading">
    <h2 id="accounts-title">{t('acc.title')}</h2>
    {#if memberAccess?.length}
      <button type="button" disabled={accountBusy} onclick={(event) => openAccount(event, null)}>{t('acc.add')}</button>
    {/if}
  </div>
  {#if memberAccess && memberAccess.length === 0}
    <p class="empty-note">{t('acc.inviteNeedsMail')}</p>
  {/if}

  {#if secret}
    <div class="secret-box" role="group" aria-labelledby="secret-title" tabindex="-1" bind:this={secretBox}>
      <h3 id="secret-title">{t('acc.secretTitle', { name: secret.name })}</h3>
      <p>{t('acc.secretHelp')}</p>
      <dl class="account-facts">
        {#if secret.login}<div><dt>{t('acc.username')}</dt><dd>{secret.login}</dd></div>{/if}
        <div><dt>{t('acc.access.temporary')}</dt><dd class="secret-value">{secret.password}</dd></div>
      </dl>
      <div class="actions">
        <button type="button" class="secondary" onclick={copySecret}>{t('acc.copy')}</button>
        <button type="button" onclick={hideSecret}>{t('acc.hide')}</button>
      </div>
      <p role="status">{copied ? t('acc.copied') : ''}</p>
    </div>
  {/if}

  {#if formOpen}
    {#key editing?.id}
      <form class="stack" onsubmit={saveAccount} bind:this={accountForm}>
        <h3>{editing ? t('sub.editNamed', { name: editing.displayName }) : t('acc.add')}</h3>
        <fieldset class="stack" disabled={accountBusy}>
          {#if !editing && memberAccess && memberAccess.length > 1}
            <fieldset class="theme-choice">
              <legend>{t('acc.accessLegend')}</legend>
              {#each memberAccess as value (value)}
                <label class="check-field">
                  <input type="radio" name="access" {value} checked={access === value} onchange={() => { access = value; }} />
                  {t(accessLabels[value])}
                </label>
              {/each}
            </fieldset>
          {/if}
          <label>
            {t('acc.displayName')}
            <input name="displayName" value={editing?.displayName ?? ''} required maxlength="100"
              {...fieldAttributes(accountFields, 'displayName', 'account')} />
            <FieldFeedback errors={accountFields} field="displayName" prefix="account" />
          </label>
          {#if !service && (editing || access === 'temporary_password')}
            <label>
              {t('acc.username')}
              <input name="username" bind:value={memberUsername} autocomplete="off" autocapitalize="none" spellcheck="false"
                minlength="3" maxlength="50" pattern={usernamePattern} required
                {...fieldAttributes(accountFields, 'username', 'account')} />
              <FieldFeedback errors={accountFields} field="username" prefix="account" />
            </label>
          {/if}
          {#if !editing}
            <label>
              <span>{t('acc.email')}{#if access === 'temporary_password'}<span class="optional">{t('common.optional')}</span>{/if}</span>
              <input type="email" name="email" bind:value={memberEmail} autocomplete="off" autocapitalize="none" spellcheck="false"
                maxlength="254" required={access === 'invitation'}
                aria-describedby={access === 'temporary_password' && memberEmail.trim() ? 'invite-hint member-email-note' : 'invite-hint'}
                {...fieldAttributes(accountFields, 'email', 'account')} />
              <FieldFeedback errors={accountFields} field="email" prefix="account" />
            </label>
            <small id="invite-hint">
              {access === 'invitation'
                ? t('acc.inviteHint')
                : t('acc.temporaryHint')}
            </small>
            {#if access === 'temporary_password' && memberEmail.trim()}
              <small id="member-email-note">{adminEmailNote(mailEnabled)}</small>
            {/if}
          {/if}
          <label>
            {t('acc.role')}
            <select name="role" value={editing?.role ?? 'user'}
              {...fieldAttributes(accountFields, 'role', 'account')}>
              <option value="user">{t('acc.role.user')}</option>
              <option value="admin">{t('acc.role.admin')}</option>
            </select>
            <FieldFeedback errors={accountFields} field="role" prefix="account" />
          </label>
          {#if editing}
            <label class="check-field">
              <input type="checkbox" name="disabled" checked={editing.disabled}
                {...fieldAttributes(accountFields, 'disabled', 'account')} />
              {t('acc.disabled')}
            </label>
            <FieldFeedback errors={accountFields} field="disabled" prefix="account" />
          {/if}
          {#if accountError}<p class="error" role="alert">{accountError}</p>{/if}
          <div class="actions">
            <button type="submit">
              {accountBusy ? t('common.saving') : editing ? t('acc.save')
                : access === 'invitation' ? t('acc.sendInvite') : t('acc.create')}
            </button>
            <button type="button" class="secondary" onclick={closeAccount}>{t('common.cancel')}</button>
          </div>
          {#if editing && !service && editing.id !== currentUserId}
            {#if confirmReset}
              <div class="confirm-box" role="group" aria-labelledby="reset-confirm-text">
                <p id="reset-confirm-text">
                  {t('acc.resetWarning')}
                </p>
                <div class="actions">
                  <button type="button" onclick={() => editing && resetPassword(editing)}>{t('acc.resetConfirm')}</button>
                  <button type="button" class="secondary" onclick={() => { confirmReset = false; }}>{t('common.cancel')}</button>
                </div>
              </div>
            {:else}
              <button type="button" class="text-button" onclick={() => { confirmReset = true; }}>
                {t('acc.reset')}
              </button>
            {/if}
          {/if}
        </fieldset>
      </form>
    {/key}
  {/if}
  <p role="status">{accountStatus}</p>
  {#if loading}<p role="status">{t('acc.loading')}</p>{/if}
  {#if usersError}
    <p class="error" role="alert">{usersError}</p>
    <button class="secondary" type="button" onclick={loadUsers}>{t('app.retry')}</button>
  {/if}
  {#if users.length}
    <ul class="entry-list">
      {#each users as user (user.id)}
        <li>
          <div class="entry-name">
            <h3>{user.displayName}</h3>
            <p>{describe(user)}</p>
          </div>
          <button type="button" class="secondary" disabled={accountBusy} aria-label={t('acc.editNamed', { name: user.displayName })}
            onclick={(event) => openAccount(event, user)}>{t('common.edit')}</button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
