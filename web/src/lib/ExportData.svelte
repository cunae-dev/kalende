<script lang="ts">
  // Export CSV (#100) : abonnements et revenus du foyer, dans la langue du compte. Le fichier est lu
  // avec le jeton de session (fetch), puis enregistré par un lien de téléchargement éphémère.
  import { onDestroy } from 'svelte';
  import { apiMessage, type CsvSeparator, type KalendeApi } from './api';
  import { downloadExport, type ExportSession } from './download-export';
  import { locale, t } from './i18n';

  let { api, exportSession }: { api: KalendeApi; exportSession?: () => ExportSession } = $props();

  // Tableurs en français : « ; » et virgule décimale ; sinon « , » et point décimal.
  let separator = $state<CsvSeparator>(locale() === 'fr' ? 'semicolon' : 'comma');
  let busy = $state(false);
  let error = $state('');
  let status = $state('');
  let activeController: AbortController | null = null;
  let destroyed = false;

  onDestroy(() => {
    destroyed = true;
    activeController?.abort();
    activeController = null;
  });

  async function download() {
    if (busy || destroyed) return;
    busy = true;
    error = '';
    status = '';
    const controller = new AbortController();
    activeController = controller;
    const session = exportSession?.();
    try {
      const name = await downloadExport(api, separator, { signal: controller.signal, session });
      if (destroyed || controller.signal.aborted || name === null) return;
      status = t('export.done', { name });
    } catch (cause) {
      if (destroyed || controller.signal.aborted || (session && !session.isActive())) return;
      error = apiMessage(cause, t('export.failed'));
    } finally {
      if (activeController === controller) activeController = null;
      if (!destroyed) busy = false;
    }
  }
</script>

<section class="settings-panel" aria-labelledby="export-title">
  <h2 id="export-title">{t('export.title')}</h2>
  <p>{t('export.intro')}</p>
  <fieldset class="theme-choice" disabled={busy}>
    <legend>{t('export.separator')}</legend>
    <label class="check-field">
      <input type="radio" name="export-separator" value="semicolon" bind:group={separator} />
      {t('export.semicolon')}
    </label>
    <label class="check-field">
      <input type="radio" name="export-separator" value="comma" bind:group={separator} />
      {t('export.comma')}
    </label>
  </fieldset>
  <div class="actions">
    <button type="button" class="secondary" disabled={busy} onclick={download}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" /></svg>
      {busy ? t('export.busy') : t('export.button')}
    </button>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <p role="status">{status}</p>
</section>
