<script lang="ts">
  // Sélecteur d'une catégorie (#92, maquette B) : le champ sert de recherche, la liste s'ouvre dessous,
  // « Aucune » et « Nouvelle… » sont des lignes de la liste. Un seul contrôle au clavier : flèches pour
  // parcourir, Entrée pour choisir, Échap pour fermer. La valeur part dans un champ caché, comme avant.
  import { tick } from 'svelte';
  import { filterOptions } from './choice';
  import { t } from './i18n';

  type Option = { value: string; label: string };
  /** Ligne « Nouvelle… » : une action, pas une valeur. */
  const CREATE = '__create__';

  let { name, legend, options, value = $bindable(''), noneLabel, required = false, invalid = false, describedBy, addLabel = t('chips.addFeminine'), onCreate, onPick }: {
    name: string;
    legend: string;
    options: Option[];
    value?: string;
    noneLabel?: string;
    /** Choix obligatoire (#92) : le formulaire refuse l'envoi tant que rien n'est choisi. */
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    addLabel?: string;
    onCreate?: (label: string) => Promise<Option>;
    /** Choix fait par la personne (pas un changement posé par le programme). */
    onPick?: () => void;
  } = $props();

  const uid = $props.id();
  const listId = `${uid}-list`;
  const optionId = (index: number) => `${uid}-option-${index}`;

  let control = $state<HTMLInputElement>();
  let open = $state(false);
  let typing = $state(false);
  let active = $state(0);
  let creating = $state(false);
  let newLabel = $state('');
  let createError = $state('');
  let createBusy = $state(false);
  let newInput = $state<HTMLInputElement>();
  let root = $state<HTMLDivElement>();

  // Clic ou toucher en dehors pendant la saisie d'un nouveau nom : on abandonne la création (#92),
  // comme Échap ; rien n'est créé sans « Ajouter ».
  function onOutside(event: PointerEvent) {
    if (!creating || createBusy) return;
    if (root && !root.contains(event.target as Node)) {
      creating = false;
      createError = '';
    }
  }

  let chosen = $derived(options.find((option) => option.value === value)?.label ?? '');
  // Texte du champ : le nom choisi quand on ne tape pas, la recherche sinon. Dérivé réassignable
  // (#137) : la saisie le remplace, un nouveau choix le remet au nom choisi, sans $effect.
  let text = $derived(chosen);
  // Une recherche en cours cache « Aucune » : cette ligne ne répond pas à la question posée.
  let searching = $derived(typing && text.trim() !== '');
  let entries = $derived.by(() => {
    const found: { value: string; label: string }[] = [];
    if (noneLabel && !searching) found.push({ value: '', label: noneLabel });
    found.push(...filterOptions(options, searching ? text : ''));
    if (onCreate) {
      const typed = searching ? text.trim() : '';
      found.push({ value: CREATE, label: typed ? t('picker.create', { label: typed }) : addLabel });
    }
    return found;
  });
  let activeId = $derived(open && entries[active] ? optionId(active) : undefined);

  // Choix obligatoire : la validation native du formulaire porte sur le champ visible (message et focus
  // du navigateur), puisque la valeur envoyée est dans un champ caché.
  $effect(() => {
    control?.setCustomValidity(required && !value ? t('picker.required') : '');
  });

  async function show() {
    if (open) return;
    open = true;
    typing = false;
    active = Math.max(entries.findIndex((entry) => entry.value === value), 0);
    await tick();
    control?.select();
  }

  async function close() {
    open = false;
    typing = false;
    text = chosen;
  }

  async function choose(entry: { value: string; label: string }) {
    if (entry.value === CREATE) { await startCreate(); return; }
    value = entry.value;
    onPick?.();
    await close();
    control?.focus();
  }

  async function startCreate() {
    open = false;
    creating = true;
    createError = '';
    newLabel = text.trim();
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
      typing = false;
      await tick();
      control?.focus();
    } catch (cause) {
      createError = cause instanceof Error ? cause.message : t('chips.addFailed');
    } finally {
      createBusy = false;
    }
  }

  function onInput() {
    typing = true;
    open = true;
    // La première ligne active est le premier vrai résultat : ni « Aucune », ni « Nouvelle… ».
    const first = entries.findIndex((entry) => entry.value !== '' && entry.value !== CREATE);
    const create = entries.findIndex((entry) => entry.value === CREATE);
    active = first >= 0 ? first : Math.max(create, 0);
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { void show(); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // Liste vide (aucune option, pas de création) : rien à parcourir, pas de division par zéro.
      if (!entries.length) return;
      active = (active + step + entries.length) % entries.length;
      return;
    }
    if (event.key === 'Enter') {
      // Entrée choisit et n'envoie pas le formulaire parent.
      if (open) {
        event.preventDefault();
        const entry = entries[active];
        if (entry) void choose(entry);
        return;
      }
      if (creating) { event.preventDefault(); void confirmCreate(); }
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      void close();
    }
    if (event.key === 'Tab' && open) void close();
  }

  function onBlur(event: FocusEvent) {
    // Un clic dans la liste garde le champ : on ferme seulement si le focus sort vraiment.
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as HTMLElement).closest('.picker')?.contains(next)) return;
    if (!creating) void close();
  }

  function onNewKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') { event.preventDefault(); void confirmCreate(); }
    if (event.key === 'Escape') { event.preventDefault(); creating = false; void tick().then(() => control?.focus()); }
  }
</script>

<svelte:window onpointerdown={onOutside} />

<div class="picker" class:open data-invalid={invalid ? 'true' : undefined} bind:this={root}>
  <span class="picker-label" id={`${uid}-label`}>{legend}</span>
  <div class="picker-box">
    <svg class="picker-glyph" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
    </svg>
    <input bind:this={control} class="picker-input" type="text" role="combobox" autocomplete="off" spellcheck="false"
      aria-labelledby={`${uid}-label`} aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
      aria-haspopup="listbox" aria-activedescendant={activeId}
      aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy} aria-required={required ? 'true' : undefined}
      bind:value={text} oninput={onInput} onkeydown={onKeydown} onblur={onBlur} onclick={show}
      placeholder={noneLabel ?? ''} />
    <!-- Valeur envoyée avec le formulaire, comme la liste native d'avant. -->
    <input type="hidden" {name} {value} />
  </div>
  {#if open}
    <ul class="picker-panel" id={listId} role="listbox" aria-labelledby={`${uid}-label`}>
      {#each entries as entry, index (entry.value)}
        <li class="picker-option" class:active={index === active} id={optionId(index)} role="option"
          aria-selected={entry.value === value}
          onmousedown={(event) => { event.preventDefault(); void choose(entry); }}
          onmouseenter={() => { active = index; }}>
          <span>{entry.label}</span>
          {#if entry.value === value && entry.value !== CREATE}<span class="picker-check" aria-hidden="true">✓</span>{/if}
        </li>
      {:else}
        <li class="picker-empty">{typing ? t('chips.noResult', { query: text }) : t('chips.noChoice', { legend })}</li>
      {/each}
    </ul>
  {/if}
  {#if creating}
    <div class="choice-create">
      <input bind:this={newInput} bind:value={newLabel} maxlength="100"
        aria-label={t('chips.newName', { legend: legend.toLowerCase() })} onkeydown={onNewKeydown} />
      <button type="button" disabled={createBusy || !newLabel.trim()} onclick={confirmCreate}>
        {createBusy ? t('chips.adding') : t('chips.add')}
      </button>
      <button type="button" class="text-button" onclick={() => { creating = false; }}>{t('common.cancel')}</button>
    </div>
    {#if createError}<p class="error" role="alert">{createError}</p>{/if}
  {/if}
</div>
