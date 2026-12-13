<script lang="ts">
  // Administration (#112) : vider les données du foyer (admin) et supprimer son compte (tous).
  // Deux fenêtres modales natives (<dialog>) : focus piégé, Échap ferme, retour au bouton d'origine.
  // Rien ne part sans confirmation écrite : le nom du foyer pour la purge et la suppression du foyer,
  // le mot de passe pour la suppression du compte.
  import { onDestroy, tick } from 'svelte';
  import { ApiError, apiMessage, type KalendeApi } from './api';
  import { downloadExport, type ExportSession } from './download-export';
  import { getFieldErrors } from './field-errors';
  import { deletionPlan, namesMatch, needsNameConfirmation } from './danger';
  import { locale, t, tp } from './i18n';

  let { api, admin, householdName, onPurged, onAccountDeleted, exportSession }: {
    api: KalendeApi;
    admin: boolean;
    householdName: string;
    onPurged: () => Promise<void> | void;
    /** Compte (et peut-être foyer) supprimé : la session est fermée par la page. */
    onAccountDeleted: (householdToo: boolean) => void;
    exportSession?: () => ExportSession;
  } = $props();

  let purgeDialog = $state<HTMLDialogElement>();
  let deleteDialog = $state<HTMLDialogElement>();
  let purgeOpener = $state<HTMLButtonElement>();
  let deleteOpener = $state<HTMLButtonElement>();

  // Purge
  let counts = $state<{ commitments: number; incomes: number } | null>(null);
  let purgeName = $state('');
  let purgePassword = $state('');
  let purgeBusy = $state(false);
  let purgeError = $state('');
  let purged = $state('');
  let exportBusy = $state(false);
  let exportError = $state('');
  let exportStatus = $state('');
  let exportController: AbortController | null = null;
  let destroyed = false;

  onDestroy(() => {
    destroyed = true;
    exportController?.abort();
    exportController = null;
  });

  // Suppression du compte
  let members = $state<number | null>(null);
  let alsoHousehold = $state(false);
  let password = $state('');
  let deleteName = $state('');
  let deleteBusy = $state(false);
  let deleteError = $state('');

  let plan = $derived(deletionPlan({ admin, members: members ?? 2, alsoHousehold }));
  let lastMember = $derived(members !== null && members <= 1);
  let canPurge = $derived(purgePassword !== '' && namesMatch(purgeName, householdName));

  /** Mauvais mot de passe : 422 sur le champ password (contrat de !127 et !129). */
  function isWrongPassword(cause: unknown) {
    return getFieldErrors(cause).has('password') || (cause instanceof ApiError && cause.code === 'invalid_password');
  }

  let canDelete = $derived(password !== '' && (!needsNameConfirmation(plan) || namesMatch(deleteName, householdName)));

  async function openPurge() {
    purgeName = '';
    purgePassword = '';
    purgeError = '';
    purged = '';
    exportError = '';
    exportStatus = '';
    counts = null;
    purgeDialog?.showModal();
    try {
      const [commitments, incomes] = await Promise.all([api.commitments(), api.incomes()]);
      counts = { commitments: commitments.length, incomes: incomes.length };
    } catch {
      counts = null;
    }
  }

  async function downloadPurgeExport() {
    if (exportBusy || purgeBusy || destroyed) return;
    exportBusy = true;
    exportStatus = '';
    exportError = '';
    const controller = new AbortController();
    exportController = controller;
    const currentSession = exportSession?.();
    try {
      const name = await downloadExport(api, locale() === 'fr' ? 'semicolon' : 'comma', {
        signal: controller.signal,
        session: currentSession,
      });
      if (destroyed || controller.signal.aborted || name === null) return;
      exportStatus = t('export.done', { name });
    } catch (cause) {
      if (destroyed || controller.signal.aborted || (currentSession && !currentSession.isActive())) return;
      exportError = apiMessage(cause, t('export.failed'));
    } finally {
      if (exportController === controller) exportController = null;
      if (!destroyed) exportBusy = false;
    }
  }

  async function purge(event: SubmitEvent) {
    event.preventDefault();
    if (purgeBusy || exportBusy || !canPurge) return;
    purgeBusy = true;
    purgeError = '';
    try {
      await api.purgeHousehold(householdName, purgePassword);
      purgeDialog?.close();
      purged = t('danger.purged');
      await onPurged();
    } catch (cause) {
      purgeError = isWrongPassword(cause) ? t('danger.wrongPassword') : apiMessage(cause, t('danger.purgeFailed'));
      purgePassword = '';
    } finally {
      purgeBusy = false;
    }
  }

  async function openDelete() {
    password = '';
    deleteName = '';
    deleteError = '';
    alsoHousehold = false;
    members = null;
    deleteDialog?.showModal();
    try {
      members = (await api.users()).length;
    } catch {
      members = null;
    }
  }

  async function remove(event: SubmitEvent) {
    event.preventDefault();
    if (deleteBusy || !canDelete) return;
    deleteBusy = true;
    deleteError = '';
    const householdToo = plan === 'household';
    try {
      // Le dernier membre emporte le foyer côté serveur ; un admin le demande explicitement.
      await api.deleteMe(password, householdToo && admin);
      deleteDialog?.close();
      onAccountDeleted(householdToo);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'last_admin') deleteError = t('danger.lastAdmin');
      else if (isWrongPassword(cause)) deleteError = t('danger.wrongPassword');
      else deleteError = apiMessage(cause, t('danger.deleteFailed'));
      password = '';
    } finally {
      deleteBusy = false;
    }
  }

  async function backTo(button: HTMLButtonElement | undefined) {
    await tick();
    button?.focus();
  }
</script>

<section class="settings-panel danger-zone" aria-labelledby="danger-title">
  <h2 id="danger-title">{t('settings.danger.title')}</h2>
  {#if purged}<p role="status">{purged}</p>{/if}

  {#if admin}
    <div class="danger-row">
      <div>
        <h3>{t('danger.purgeTitle')}</h3>
        <p class="empty-note">{t('danger.purgeHelp')}</p>
      </div>
      <button type="button" class="secondary danger-outline" bind:this={purgeOpener} onclick={openPurge}>{t('danger.purgeOpen')}</button>
    </div>
  {/if}

  <div class="danger-row">
    <div>
      <h3>{t('danger.deleteTitle')}</h3>
      <p class="empty-note">{admin ? t('danger.deleteHelpAdmin') : t('danger.deleteHelp')}</p>
    </div>
    <button type="button" class="danger" bind:this={deleteOpener} onclick={openDelete}>{t('danger.deleteOpen')}</button>
  </div>
</section>

<dialog class="danger-dialog" bind:this={purgeDialog} aria-labelledby="purge-dialog-title" onclose={() => backTo(purgeOpener)}>
  <form method="dialog" class="stack" onsubmit={purge}>
    <h2 id="purge-dialog-title">{t('danger.purgeTitle')}</h2>
    <p>{t('danger.purgeExplain')}</p>
    <p class="empty-note">{t('danger.purgeKeeps')}</p>
    <p class="empty-note">{t('danger.purgeBackup')}</p>
    <div class="actions">
      <button type="button" class="secondary" disabled={exportBusy || purgeBusy} onclick={downloadPurgeExport}>
        {exportBusy ? t('export.busy') : t('export.button')}
      </button>
    </div>
    {#if exportError}<p class="error" role="alert">{exportError}</p>{/if}
    <span role="status">{exportStatus}</span>
    {#if counts}
      <p><strong>{tp('danger.countCommitmentsOne', 'danger.countCommitmentsOther', counts.commitments)}</strong>,
        <strong>{tp('danger.countIncomesOne', 'danger.countIncomesOther', counts.incomes)}</strong>
        {t('danger.willBeDeleted')}</p>
    {/if}
    <label>
      {t('danger.typeName', { name: householdName })}
      <input bind:value={purgeName} autocomplete="off" spellcheck="false" />
    </label>
    <label>
      {t('login.password')}
      <input type="password" bind:value={purgePassword} autocomplete="current-password" />
    </label>
    {#if purgeError}<p class="error" role="alert">{purgeError}</p>{/if}
    <div class="actions">
      <button type="submit" class="danger" disabled={purgeBusy || exportBusy || !canPurge}>
        {purgeBusy ? t('danger.working') : t('danger.purgeConfirm')}
      </button>
      <button type="button" class="secondary" onclick={() => purgeDialog?.close()}>{t('common.cancel')}</button>
    </div>
  </form>
</dialog>

<dialog class="danger-dialog" bind:this={deleteDialog} aria-labelledby="delete-dialog-title" onclose={() => backTo(deleteOpener)}>
  <form method="dialog" class="stack" onsubmit={remove}>
    <h2 id="delete-dialog-title">{t('danger.deleteTitle')}</h2>
    {#if lastMember}
      <p class="budget-alert">{t('danger.lastMember')}</p>
    {:else if admin}
      <fieldset class="theme-choice">
        <legend>{t('danger.alsoHousehold')}</legend>
        <label class="check-field">
          <input type="radio" name="also-household" checked={!alsoHousehold} onchange={() => { alsoHousehold = false; }} />
          {t('danger.onlyMe')}
        </label>
        <label class="check-field">
          <input type="radio" name="also-household" checked={alsoHousehold} onchange={() => { alsoHousehold = true; }} />
          {t('danger.householdToo')}
        </label>
      </fieldset>
    {/if}
    <p>{plan === 'household' ? t('danger.deleteHouseholdExplain') : t('danger.deleteAccountExplain')}</p>
    <label>
      {t('login.password')}
      <input type="password" bind:value={password} autocomplete="current-password" />
    </label>
    {#if needsNameConfirmation(plan)}
      <label>
        {t('danger.typeName', { name: householdName })}
        <input bind:value={deleteName} autocomplete="off" spellcheck="false" />
      </label>
    {/if}
    {#if deleteError}<p class="error" role="alert">{deleteError}</p>{/if}
    <div class="actions">
      <button type="submit" class="danger" disabled={deleteBusy || !canDelete}>
        {deleteBusy ? t('danger.working') : plan === 'household' ? t('danger.deleteHouseholdConfirm') : t('danger.deleteAccountConfirm')}
      </button>
      <button type="button" class="secondary" onclick={() => deleteDialog?.close()}>{t('common.cancel')}</button>
    </div>
  </form>
</dialog>
