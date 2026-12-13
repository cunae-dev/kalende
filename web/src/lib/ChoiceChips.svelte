<script lang="ts">
  // Choix unique en pastilles (#49) : de vrais boutons radio (clavier, formulaire, lecteur
  // d'écran), avec une recherche quand la liste est longue et un ajout sur place. Les catégories,
  // elles, passent par ReferenceSelect (#92).
  import { tick } from 'svelte';
  import { normalizeSearch, sortByLabel } from './choice';
  import { t } from './i18n';

  type Option = { value: string; label: string };

  let { name, legend, options, value = $bindable(''), noneLabel, required = false, invalid = false, describedBy, addLabel = t('chips.addFeminine'), onCreate, onPick }: {
    name: string;
    legend: string;
    options: Option[];
    value?: string;
    noneLabel?: string;
    /** Le navigateur refuse l'envoi du formulaire tant qu'aucun choix n'est fait. */
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    addLabel?: string;
    onCreate?: (label: string) => Promise<Option>;
    /** Choix fait par la personne (pas un changement posé par le programme). */
    onPick?: () => void;
  } = $props();

  const searchFrom = 8;
  let query = $state('');
  let creating = $state(false);
  let newLabel = $state('');
  let createError = $state('');
  let createBusy = $state(false);
  let newInput = $state<HTMLInputElement>();
  let group = $state<HTMLFieldSetElement>();

  let sorted = $derived(sortByLabel(options));

  let visible = $derived.by(() => {
    const q = normalizeSearch(query);
    const shown = q ? sorted.filter((option) => normalizeSearch(option.label).includes(q)) : sorted;
    // L'option choisie reste visible même si la recherche ne la trouve pas.
    const chosen = options.find((option) => option.value === value);
    return chosen && !shown.includes(chosen) ? [chosen, ...shown] : shown;
  });

  async function startCreate() {
    creating = true;
    createError = '';
    newLabel = query.trim();
    await tick();
    newInput?.focus();
  }

  async function confirmCreate() {
    const label = newLabel.trim();
    if (!label || !onCreate || createBusy) return;
    createBusy = true;
    createError = '';
    try {
      const option = await onCreate(label);
      value = option.value;
      onPick?.();
      creating = false;
      query = '';
      await tick();
      group?.querySelector<HTMLElement>(`input[value="${CSS.escape(option.value)}"]`)?.focus();
    } catch (cause) {
      createError = cause instanceof Error ? cause.message : t('chips.addFailed');
    } finally {
      createBusy = false;
    }
  }

  // Le champ est dans le formulaire parent : sans cela, Entrée l'enverrait.
  function onSearchKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') event.preventDefault();
  }

  function onNewKeydown(event: KeyboardEvent) {
    // Entrée ajoute sans envoyer le formulaire parent ; Échap annule.
    if (event.key === 'Enter') { event.preventDefault(); void confirmCreate(); }
    if (event.key === 'Escape') { event.preventDefault(); creating = false; }
  }
</script>

<fieldset class="choice" bind:this={group} data-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}>
  <legend>{legend}</legend>
  {#if options.length >= searchFrom}
    <input class="choice-search" type="search" bind:value={query} placeholder={t('chips.search')} aria-label={t('chips.searchIn', { legend })}
      onkeydown={onSearchKeydown} />
  {/if}
  <div class="choice-list">
    {#if noneLabel}
      <label class="chip"><input type="radio" {name} value="" bind:group={value} onchange={onPick} /><span>{noneLabel}</span></label>
    {/if}
    {#each visible as option (option.value)}
      <label class="chip"><input type="radio" {name} value={option.value} bind:group={value} {required} onchange={onPick} /><span>{option.label}</span></label>
    {/each}
    {#if required && visible.length === 0}
      <!-- Aucune pastille affichée (liste vide ou recherche sans résultat) : le choix reste exigé. -->
      <input class="visually-hidden" type="radio" {name} value="" required tabindex="-1" aria-label={t('chips.noChoice', { legend })} />
    {/if}
    {#if onCreate && !creating}
      <button type="button" class="chip chip-add" onclick={startCreate}>{addLabel}</button>
    {/if}
  </div>
  {#if query && visible.length === 0}<p class="choice-empty">{t('chips.noResult', { query })}</p>{/if}
  {#if creating}
    <div class="choice-create">
      <input bind:this={newInput} bind:value={newLabel} maxlength="100" aria-label={t('chips.newName', { legend: legend.toLowerCase() })}
        onkeydown={onNewKeydown} />
      <button type="button" disabled={createBusy || !newLabel.trim()} onclick={confirmCreate}>{createBusy ? t('chips.adding') : t('chips.add')}</button>
      <button type="button" class="text-button" onclick={() => { creating = false; }}>{t('common.cancel')}</button>
    </div>
    {#if createError}<p class="error" role="alert">{createError}</p>{/if}
  {/if}
</fieldset>
