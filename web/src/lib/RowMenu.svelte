<script lang="ts" generics="Id extends string">
  // Menu « ⋯ » d'une ligne (#109) : un seul bouton par ligne au lieu de deux boutons et d'un dépliant.
  // Motif « menu bouton » (ARIA APG) : Entrée, Espace ou flèches ouvrent, Échap ferme et rend le focus,
  // un clic ailleurs ferme. Cibles de 44 px, rien ne dépend du survol.
  import { tick } from 'svelte';
  import { menuKey, openerKey } from './row-menu';

  type Item = { id: Id; label: string; danger?: boolean };

  let { label, items, disabled = false, onSelect }: {
    /** Nom accessible du bouton, ex. « Actions pour Box internet ». */
    label: string;
    items: Item[];
    disabled?: boolean;
    /** Le bouton est rendu pour y revenir après l'action (fermeture d'un formulaire). */
    onSelect: (id: Id, opener: HTMLButtonElement) => void;
  } = $props();

  const menuId = `row-menu-${Math.random().toString(36).slice(2, 10)}`;
  let open = $state(false);
  // Ouvert vers le haut quand il n'y a pas la place en dessous (menu bas de l'écran sur téléphone).
  let up = $state(false);
  let trigger = $state<HTMLButtonElement>();
  let menu = $state<HTMLUListElement>();

  function entries() {
    return [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
  }

  async function show(focusIndex = 0) {
    up = false;
    open = true;
    await tick();
    const bottomBar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height')) || 0;
    const rect = menu?.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    if (rect && rect.bottom > innerHeight - bottomBar * rem && rect.top - rect.height > 0) up = true;
    entries()[focusIndex]?.focus();
  }

  function hide(restore: boolean) {
    open = false;
    if (restore) trigger?.focus();
  }

  function onTriggerKey(event: KeyboardEvent) {
    const index = openerKey(event.key, items.length);
    if (index === null) return;
    event.preventDefault();
    void show(index);
  }

  function onMenuKey(event: KeyboardEvent) {
    const list = entries();
    const move = menuKey(event.key, list.indexOf(document.activeElement as HTMLButtonElement), list.length);
    if (!move) return;
    if ('focus' in move) {
      event.preventDefault();
      list[move.focus]?.focus();
    } else {
      if (move.close === 'restore') event.preventDefault();
      hide(move.close === 'restore');
    }
  }

  function choose(id: Id) {
    open = false;
    if (trigger) onSelect(id, trigger);
  }

  function onWindowPointer(event: PointerEvent) {
    if (!open) return;
    const target = event.target as Node;
    if (!menu?.contains(target) && !trigger?.contains(target)) hide(false);
  }
</script>

<svelte:window onpointerdown={onWindowPointer} />

<div class="row-menu">
  <button type="button" class="secondary row-menu-trigger" bind:this={trigger} {disabled}
    aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
    onclick={() => (open ? hide(false) : show())} onkeydown={onTriggerKey}>
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
    </svg>
  </button>
  {#if open}
    <ul class="row-menu-list" class:up role="menu" id={menuId} aria-label={label} bind:this={menu} onkeydown={onMenuKey}>
      {#each items as item (item.id)}
        <li role="none">
          <button type="button" role="menuitem" tabindex="-1" class:danger={item.danger}
            onclick={() => choose(item.id)}>{item.label}</button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
