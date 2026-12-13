<script lang="ts">
  import { t } from './i18n';
  import { PASSWORD_MIN_LENGTH } from './password';
  // Changement de mot de passe : dans « Compte », ou imposé après un mot de passe provisoire (#60).
  // L'API ferme alors toutes les sessions : il faut se reconnecter avec le nouveau.
  import FieldFeedback from './FieldFeedback.svelte';
  import { apiMessage, type KalendeApi } from './api';
  import { fieldAttributes, getFieldErrors, type FieldErrors } from './field-errors';

  let { api, forced = false, labelledby, onChanged }: {
    api: KalendeApi;
    forced?: boolean;
    labelledby: string;
    onChanged: () => void;
  } = $props();

  let busy = $state(false);
  let error = $state('');
  let fieldErrors = $state<FieldErrors>(new Map());

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    error = '';
    fieldErrors = new Map();
    busy = true;
    try {
      await api.changePassword(String(fields.get('currentPassword')), String(fields.get('newPassword')));
      form.reset();
      onChanged();
    } catch (cause) {
      fieldErrors = getFieldErrors(cause);
      error = apiMessage(cause, t('password.failed'));
    } finally {
      busy = false;
    }
  }
</script>

<form class="stack" aria-labelledby={labelledby} onsubmit={submit}>
  <fieldset class="stack" disabled={busy}>
    <label>
      {forced ? t('acc.access.temporary') : t('password.current')}
      <input type="password" name="currentPassword" autocomplete="current-password" maxlength="200" required
        {...fieldAttributes(fieldErrors, 'currentPassword', 'password')} />
      <FieldFeedback errors={fieldErrors} field="currentPassword" prefix="password" />
    </label>
    <label>
      {t('password.new')}
      <input type="password" name="newPassword" autocomplete="new-password" minlength={PASSWORD_MIN_LENGTH} maxlength="200" required
        aria-describedby="new-password-hint" {...fieldAttributes(fieldErrors, 'newPassword', 'password')} />
      <FieldFeedback errors={fieldErrors} field="newPassword" prefix="password" />
    </label>
    <small id="new-password-hint">{forced ? t('password.hintForced') : t('password.hint')}</small>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button type="submit">{busy ? t('common.saving') : forced ? t('password.saveForced') : t('password.change')}</button>
  </fieldset>
</form>
