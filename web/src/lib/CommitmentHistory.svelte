<script lang="ts">
  // Historique des prix d'un abonnement (#117, sorti de Commitments.svelte) : liste des prix datés,
  // « Corriger » pour tout membre, « Supprimer » pour l'admin (jamais le premier prix), avec confirmation.
  import { apiMessage, type Commitment, type KalendeApi, type Revision } from './api';
  import { dateLabel, formatMoney, scheduleLabel } from './format';
  import { t } from './i18n';
  import { revisionActions } from './revision-actions';

  let { api, commitment, admin, disabled = false, onCorrect, onDeleted }: {
    api: KalendeApi;
    commitment: Commitment;
    admin: boolean;
    /** Formulaire en cours d'envoi dans la liste : les boutons attendent. */
    disabled?: boolean;
    onCorrect: (opener: HTMLButtonElement, revision: Revision) => void;
    onDeleted: () => Promise<void>;
  } = $props();

  let deleting = $state<Revision | null>(null);
  let deleteError = $state('');
  let busy = $state(false);

  async function removeRevision() {
    if (!admin || !deleting || busy) return;
    busy = true;
    deleteError = '';
    try {
      await api.deleteRevision(commitment.id, deleting.id);
      deleting = null;
      await onDeleted();
    } catch (cause) {
      deleteError = apiMessage(cause, t('sub.revisionDeleteFailed'));
    } finally {
      busy = false;
    }
  }
</script>

<div class="entry-history" role="region" aria-label={t('sub.historyOf', { name: commitment.name })}>
  <ol>
    {#each commitment.revisions as revision, index (revision.id)}
      {@const allowed = revisionActions(admin, index)}
      <li>
        {dateLabel(revision.effectiveFrom)} — {formatMoney(revision.amountCents, commitment.currency)}
        {#if revision.schedule} ({scheduleLabel(revision.schedule).toLowerCase()}){/if}
        <div class="actions">
          {#if allowed.correct}
            <button type="button" class="text-button" disabled={disabled || busy}
              aria-label={t('sub.correctNamed', { date: dateLabel(revision.effectiveFrom), name: commitment.name })}
              onclick={(event) => onCorrect(event.currentTarget, revision)}>{t('sub.correct')}</button>
          {/if}
          {#if allowed.remove}
            <button type="button" class="text-button" disabled={disabled || busy}
              aria-label={t('sub.deleteNamed', { date: dateLabel(revision.effectiveFrom), name: commitment.name })}
              onclick={() => { deleting = revision; deleteError = ''; }}>{t('common.delete')}</button>
          {/if}
        </div>
        {#if allowed.remove && deleting?.id === revision.id}
          <p>{t('sub.deleteConfirm', { date: dateLabel(revision.effectiveFrom) })}</p>
          {#if deleteError}<p class="error" role="alert">{deleteError}</p>{/if}
          <div class="actions">
            <button type="button" disabled={disabled || busy} onclick={removeRevision}>{t('common.confirmDelete')}</button>
            <button type="button" class="secondary" disabled={disabled || busy} onclick={() => { deleting = null; }}>{t('common.cancel')}</button>
          </div>
        {/if}
      </li>
    {/each}
  </ol>
</div>
