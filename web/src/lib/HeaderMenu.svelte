<script lang="ts">
  // Menu de l'en-tête (#62, #97) : bouton icône seule, panneau déroulant. Échap le ferme et rend
  // le focus au bouton ; il se ferme aussi quand le focus ou un clic part ailleurs.
  import { tick, type Snippet } from 'svelte';

  let { id, label, icon, children }: { id: string; label: string; icon: Snippet; children: Snippet } = $props();

  let open = $state(false);
  let root = $state<HTMLDivElement>();
  let button = $state<HTMLButtonElement>();

  async function toggle() {
    open = !open;
    if (!open) return;
    await tick();
    root?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }

  function onKeydown(event: KeyboardEvent) {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    open = false;
    button?.focus();
  }

  function onFocusout(event: FocusEvent) {
    // relatedTarget vide : clic sur une zone non focalisable, traité par onOutside.
    if (event.relatedTarget && !root?.contains(event.relatedTarget as Node)) open = false;
  }

  function onOutside(event: PointerEvent) {
    if (open && !root?.contains(event.target as Node)) open = false;
  }
</script>

<svelte:window onpointerdown={onOutside} onkeydown={onKeydown} />

<div class="header-menu" bind:this={root} onfocusout={onFocusout}>
  <button type="button" class="secondary icon-button" bind:this={button} title={label}
    aria-expanded={open} aria-controls={id} onclick={toggle}>
    {@render icon()}
    <span class="visually-hidden">{label}</span>
  </button>
  <div {id} class="header-panel" role="group" aria-label={label} hidden={!open}>
    {#if open}{@render children()}{/if}
  </div>
</div>
