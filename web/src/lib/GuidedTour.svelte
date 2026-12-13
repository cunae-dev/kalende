<script lang="ts">
  // Visite guidée : la zone de l'étape est mise en lumière (contour qui pulse), le reste de l'écran
  // est assombri, et une fiche l'explique. Fenêtre modale : le reste de la page est inerte, Échap
  // ou « Passer la visite » la ferment, le focus va au titre de chaque étape. Sans animation quand
  // le système demande moins de mouvement.
  import { onMount, tick } from 'svelte';
  import { t } from './i18n';
  import type { Section } from './navigation';
  import { prefersReducedMotion } from './onboarding';
  import { spotlight, tourSteps, type Box } from './tour';

  let { onNavigate, onClose }: {
    /** Affiche la section de l'étape (accueil, revenus…). */
    onNavigate: (section: Section) => void;
    /** Fin de la visite, terminée ou passée. */
    onClose: () => void;
  } = $props();

  const still = prefersReducedMotion();
  let index = $state(0);
  let spot = $state<Box | null>(null);
  let card = $state<HTMLDivElement | null>(null);
  let heading = $state<HTMLHeadingElement | null>(null);
  // Position de la fiche, posée par propriétés CSS (la politique de sécurité refuse l'attribut style).
  let place = $state<{ top?: number; bottom?: number; left: number; width: number }>({ bottom: 16, left: 16, width: 380 });
  let target: Element | null = null;
  let run = 0;
  // La zone peut bouger après coup (données rechargées, écran chargé à la demande) : on suit sa taille.
  let observer: ResizeObserver | null = null;

  const step = $derived(tourSteps[index]!);
  const last = $derived(index === tourSteps.length - 1);

  // Fiche : sous la zone si elle y tient, sinon au-dessus, sinon en bas de l'écran (la zone éclairée
  // s'arrête alors au-dessus d'elle). Pleine largeur sur téléphone, au-dessus de la barre d'onglets.
  function measure() {
    if (!target || !card) return;
    const view = { width: innerWidth, height: innerHeight };
    const box = target.getBoundingClientRect();
    const cardHeight = card.offsetHeight;
    const narrow = view.width < 832;
    const nav = narrow ? (document.querySelector('.app-nav')?.getBoundingClientRect().height ?? 0) : 0;
    const width = narrow ? view.width - 24 : Math.min(380, view.width - 32);
    const left = narrow ? 12 : Math.min(Math.max(box.left, 16), view.width - width - 16);
    const limit = view.height - nav - 12;
    if (box.bottom + 16 + cardHeight <= limit) {
      place = { top: box.bottom + 16, left, width };
      spot = spotlight(box, view, nav);
    } else if (box.top - 16 - cardHeight >= 8) {
      place = { top: box.top - 16 - cardHeight, left, width };
      spot = spotlight(box, view, nav);
    } else {
      place = { bottom: nav + 12, left, width };
      spot = spotlight(box, view, cardHeight + nav + 24);
    }
  }

  async function findTarget(selector: string): Promise<Element | null> {
    // Les écrans se chargent à la demande : on attend la zone quelques secondes au plus.
    for (let tries = 0; tries < 60; tries++) {
      const found = document.querySelector(selector);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  }

  async function show(next: number) {
    const ticket = ++run;
    index = next;
    spot = null;
    onNavigate(tourSteps[next]!.section);
    const found = await findTarget(tourSteps[next]!.target);
    if (ticket !== run) return;
    target = found;
    target?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
    observer?.disconnect();
    observer?.observe(document.body);
    if (target) observer?.observe(target);
    await tick();
    measure();
    heading?.focus();
    // Le défilement doux se termine après : on remesure une fois posé.
    setTimeout(() => { if (ticket === run) measure(); }, still ? 100 : 450);
  }

  function close() {
    run++;
    onClose();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    // Le focus reste dans la fiche.
    if (event.key === 'Tab' && card) {
      const items = [...card.querySelectorAll<HTMLElement>('button')];
      const first = items[0], end = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === heading)) { event.preventDefault(); end?.focus(); }
      else if (!event.shiftKey && document.activeElement === end) { event.preventDefault(); first?.focus(); }
    }
  }

  onMount(() => {
    // Le reste de la page devient inerte le temps de la visite (clavier, souris, lecteurs d'écran).
    const outside = [...document.querySelectorAll('.site-header, .app-layout')];
    for (const element of outside) element.setAttribute('inert', '');
    observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure());
    observer?.observe(document.body);
    addEventListener('resize', measure);
    addEventListener('scroll', measure, true);
    void show(0);
    return () => {
      for (const element of outside) element.removeAttribute('inert');
      removeEventListener('resize', measure);
      removeEventListener('scroll', measure, true);
      observer?.disconnect();
    };
  });
</script>

<svelte:window onkeydown={onKeydown} />

<div class="tour" class:still role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
  <div class="tour-blocker" aria-hidden="true"></div>
  {#if spot}
    <div class="tour-spot" aria-hidden="true"
      style:top={`${spot.top}px`} style:left={`${spot.left}px`} style:width={`${spot.width}px`} style:height={`${spot.height}px`}></div>
  {:else}
    <div class="tour-dim" aria-hidden="true"></div>
  {/if}
  <div class="tour-card" bind:this={card}
    style:top={place.top === undefined ? null : `${place.top}px`} style:bottom={place.bottom === undefined ? null : `${place.bottom}px`}
    style:left={`${place.left}px`} style:width={`${place.width}px`}>
    <p class="tour-progress">{t('tour.progress', { step: index + 1, total: tourSteps.length })}</p>
    {#key index}
      <div class="tour-body">
        <h2 id="tour-title" tabindex="-1" bind:this={heading}>{t(step.title)}</h2>
        <p id="tour-text">{t(step.text)}</p>
      </div>
    {/key}
    <div class="tour-actions">
      <button type="button" class="text-button" onclick={close}>{t('tour.skip')}</button>
      <span class="tour-nav">
        {#if index > 0}
          <button type="button" class="secondary" onclick={() => show(index - 1)}>{t('tour.previous')}</button>
        {/if}
        <button type="button" onclick={() => (last ? close() : show(index + 1))}>{last ? t('tour.finish') : t('tour.next')}</button>
      </span>
    </div>
  </div>
</div>

<style>
  .tour { position: fixed; inset: 0; z-index: 60; }
  .tour-blocker { position: absolute; inset: 0; }
  .tour-dim { position: absolute; inset: 0; background: rgb(15 23 42 / .6); }
  /* L'ombre immense de la zone assombrit tout le reste ; le contour pulse pour attirer l'œil. */
  .tour-spot {
    position: fixed;
    border-radius: .9rem;
    box-shadow: 0 0 0 200vmax rgb(15 23 42 / .6);
    outline: 3px solid var(--primary);
    outline-offset: 0;
    pointer-events: none;
    transition: top .35s ease, left .35s ease, width .35s ease, height .35s ease;
    animation: tour-pulse 1.8s ease-in-out infinite;
  }
  @keyframes tour-pulse {
    0%, 100% { outline-color: var(--primary); outline-offset: 0; }
    50% { outline-color: color-mix(in srgb, var(--primary) 45%, transparent); outline-offset: 5px; }
  }
  .tour-card {
    position: fixed;
    display: grid;
    gap: .6rem;
    padding: 1.1rem 1.2rem;
    border: 2px solid var(--tint-border);
    border-radius: .8rem;
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 1rem 2.5rem -1rem rgb(0 0 0 / .45);
    transition: top .35s ease, left .35s ease, bottom .35s ease;
  }
  .tour-progress { margin: 0; color: var(--accent); font-size: .85rem; font-weight: 700; letter-spacing: .02em; }
  .tour-body { display: grid; gap: .4rem; animation: tour-in .35s ease-out; }
  @keyframes tour-in { from { opacity: 0; transform: translateY(6px); } }
  .tour-body h2 { margin: 0; font-size: 1.2rem; outline: none; }
  .tour-body p { margin: 0; color: var(--muted); line-height: 1.5; }
  .tour-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; }
  .tour-nav { display: flex; gap: .5rem; margin-left: auto; }
  .still .tour-spot, .still .tour-card, .still .tour-body { transition: none; animation: none; }
</style>
