<script lang="ts">
  // Options du foyer (#105), réglées par l'admin : séparer les dépenses pro et perso.
  // Désactivée, rien ne change à l'écran ; activée, la limite mensuelle ne porte que sur le perso.
  import { apiMessage, type KalendeApi } from './api';
  import { t } from './i18n';

  let { api, proEnabled, onChanged }: {
    api: KalendeApi;
    proEnabled: boolean;
    onChanged: () => Promise<void> | void;
  } = $props();

  let busy = $state(false);
  let error = $state('');
  let feedback = $state('');

  async function toggle(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const next = input.checked;
    busy = true;
    error = '';
    feedback = '';
    try {
      await api.setProEnabled(next);
      feedback = next ? t('pro.enabled') : t('pro.disabled');
      await onChanged();
    } catch (cause) {
      input.checked = !next;
      error = apiMessage(cause, t('pro.saveFailed'));
    } finally {
      busy = false;
    }
  }
</script>

<section class="settings-panel" aria-labelledby="household-options-title">
  <h2 id="household-options-title">{t('pro.optionsTitle')}</h2>
  <label class="check-field">
    <input type="checkbox" checked={proEnabled} disabled={busy} onchange={toggle} aria-describedby="pro-option-help" />
    {t('pro.option')}
  </label>
  <small id="pro-option-help">{t('pro.optionHelp')}</small>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <p role="status">{feedback}</p>
</section>
