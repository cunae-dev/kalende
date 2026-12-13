<script lang="ts">
  // Accueil d'un nouveau foyer (#104), en trois étapes : bienvenue, moyens de paiement, c'est prêt.
  // Chaque moyen de paiement (une carte, un prélèvement…) est un simple nom, ajouté tout de suite par
  // l'API existante ; jamais de numéro de carte. Animations intégrées à Svelte, aucune dépendance,
  // et aucune quand le système demande moins de mouvement.
  import { tick } from 'svelte';
  import { fade, fly, scale } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { cubicOut, backOut } from 'svelte/easing';
  import { apiMessage, type KalendeApi, type Reference } from './api';
  import { t, tp } from './i18n';
  import {
    alreadyAdded, onboardingSteps, prefersReducedMotion, remainingSuggestions, stepNumber, suggestionKeys, type OnboardingStep,
  } from './onboarding';

  let { api, household, displayName, onFinish }: {
    api: KalendeApi;
    household: string;
    displayName: string;
    /** Fin de l'accueil, terminé ou passé : le tableau de bord prend la place. */
    onFinish: () => void;
  } = $props();

  const still = prefersReducedMotion();
  const ms = (duration: number) => (still ? 0 : duration);

  let step = $state<OnboardingStep>('welcome');
  // Sens du passage, pour que l'étape suivante arrive de droite et la précédente de gauche.
  let direction = $state(1);
  let methods = $state<Reference[]>([]);
  let name = $state('');
  let busy = $state(false);
  let removing = $state<string | null>(null);
  let error = $state('');
  let announce = $state('');
  let heading = $state<HTMLHeadingElement | null>(null);
  let input = $state<HTMLInputElement | null>(null);

  const suggestions = $derived(remainingSuggestions(suggestionKeys.map((key) => ({ key, label: t(key) })), methods));

  async function go(next: OnboardingStep) {
    direction = onboardingSteps.indexOf(next) >= onboardingSteps.indexOf(step) ? 1 : -1;
    error = '';
    step = next;
    await tick();
    // Le titre de l'étape prend le focus : le lecteur d'écran l'annonce, le clavier repart de là.
    heading?.focus();
  }

  async function add(label: string) {
    const value = label.trim();
    if (!value || busy) return;
    if (alreadyAdded(value, methods)) {
      error = t('onboarding.duplicate', { name: value });
      return;
    }
    busy = true;
    error = '';
    try {
      const created = await api.addReference('payment-methods', value);
      methods = [...methods, created];
      announce = t('onboarding.added', { name: created.name });
      if (value === name.trim()) name = '';
    } catch (cause) {
      error = apiMessage(cause, t('chips.addFailed'));
    } finally {
      busy = false;
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    await add(name);
    input?.focus();
  }

  async function remove(method: Reference) {
    if (removing) return;
    removing = method.id;
    error = '';
    try {
      await api.removeReference('payment-methods', method.id);
      methods = methods.filter(({ id }) => id !== method.id);
      announce = t('onboarding.removed', { name: method.name });
      input?.focus();
    } catch (cause) {
      error = apiMessage(cause, t('onboarding.removeFailed'));
    } finally {
      removing = null;
    }
  }
</script>

<section class="onboarding" aria-labelledby="onboarding-title" in:fly={{ y: 18, duration: ms(420), easing: cubicOut }}>
  <div class="glow" aria-hidden="true"></div>

  <div class="progress">
    <p class="visually-hidden">{t('onboarding.progress', { step: stepNumber(step), total: onboardingSteps.length })}</p>
    <ol aria-hidden="true">
      {#each onboardingSteps as item (item)}
        <li class:active={item === step} class:passed={stepNumber(item) < stepNumber(step)}></li>
      {/each}
    </ol>
    {#if step !== 'done'}
      <button type="button" class="text-button skip" onclick={onFinish}>{t('onboarding.skip')}</button>
    {/if}
  </div>

  <div class="stage">
    {#key step}
      <div class="step"
        in:fly={{ x: 36 * direction, duration: ms(380), delay: ms(120), easing: cubicOut }}
        out:fly={{ x: -36 * direction, duration: ms(220), easing: cubicOut }}>
        {#if step === 'welcome'}
          <div class="art" aria-hidden="true">
            <svg viewBox="0 0 160 120" class="calendar">
              <rect class="sheet" x="22" y="18" width="116" height="90" rx="12" />
              <rect class="band" x="22" y="18" width="116" height="24" rx="12" />
              <rect class="band-fill" x="22" y="30" width="116" height="12" />
              <circle class="ring" cx="52" cy="18" r="5" />
              <circle class="ring" cx="108" cy="18" r="5" />
              {#each Array.from({ length: 12 }, (_, i) => i) as i (i)}
                <circle class="day" class:due={i === 2 || i === 7 || i === 9} style:--i={i}
                  cx={42 + (i % 4) * 25} cy={58 + Math.floor(i / 4) * 17} r={i === 2 || i === 7 || i === 9 ? 5.5 : 3.5} />
              {/each}
            </svg>
          </div>
          <h2 id="onboarding-title" tabindex="-1" bind:this={heading}>{t('onboarding.welcome.title', { name: displayName })}</h2>
          <p class="lead">{t('onboarding.welcome.text', { household })}</p>
          <ul class="promises">
            <li style:--i={0}>{t('onboarding.welcome.point1')}</li>
            <li style:--i={1}>{t('onboarding.welcome.point2')}</li>
            <li style:--i={2}>{t('onboarding.welcome.point3')}</li>
          </ul>
          <div class="actions">
            <button type="button" class="cta" onclick={() => go('methods')}>{t('onboarding.start')}</button>
          </div>
        {:else if step === 'methods'}
          <h2 id="onboarding-title" tabindex="-1" bind:this={heading}>{t('onboarding.methods.title')}</h2>
          <p class="lead">{t('onboarding.methods.text')}</p>

          <form class="add" onsubmit={submit}>
            <label for="onboarding-name">{t('onboarding.methods.label')}</label>
            <div class="add-row">
              <input id="onboarding-name" bind:this={input} bind:value={name} maxlength="100" autocomplete="off"
                placeholder={t('onboarding.methods.placeholder')} aria-describedby="onboarding-hint" />
              <button type="submit" disabled={busy || !name.trim()}>{busy ? t('chips.adding') : t('chips.add')}</button>
            </div>
            <small id="onboarding-hint">{t('onboarding.methods.hint')}</small>
          </form>

          {#if suggestions.length}
            <div class="suggestions" role="group" aria-label={t('onboarding.methods.suggestions')}>
              {#each suggestions as suggestion, i (suggestion.key)}
                <button type="button" class="suggestion" style:--i={i} disabled={busy}
                  animate:flip={{ duration: ms(260) }}
                  out:scale={{ start: 0.6, duration: ms(180) }}
                  onclick={() => add(suggestion.label)}>
                  <span aria-hidden="true">+</span> {suggestion.label}
                </button>
              {/each}
            </div>
          {/if}

          {#if error}<p class="error" role="alert">{error}</p>{/if}

          {#if methods.length}
            <ul class="added" aria-label={t('onboarding.methods.list')}>
              {#each methods as method (method.id)}
                <li animate:flip={{ duration: ms(260) }}
                  in:scale={{ start: 0.85, duration: ms(320), easing: backOut }}
                  out:fade={{ duration: ms(160) }}>
                  <span class="dot" aria-hidden="true"></span>
                  <span class="label">{method.name}</span>
                  <button type="button" class="remove" disabled={removing === method.id}
                    aria-label={t('onboarding.remove', { name: method.name })} onclick={() => remove(method)}>×</button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="empty">{t('onboarding.methods.empty')}</p>
          {/if}

          <div class="actions">
            <button type="button" class="secondary" onclick={() => go('welcome')}>{t('onboarding.back')}</button>
            <button type="button" class="cta" onclick={() => go('done')}>
              {methods.length ? t('onboarding.next') : t('onboarding.later')}
            </button>
          </div>
        {:else}
          <div class="art" aria-hidden="true">
            <svg viewBox="0 0 120 120" class="check">
              {#each Array.from({ length: 8 }, (_, i) => i) as i (i)}
                <circle class="spark" style:--a={`${i * 45}deg`} cx="60" cy="60" r="3" />
              {/each}
              <circle class="disc" cx="60" cy="60" r="34" />
              <path class="tick" d="M44 61 l11 11 l22 -24" />
            </svg>
          </div>
          <h2 id="onboarding-title" tabindex="-1" bind:this={heading}>{t('onboarding.done.title')}</h2>
          <p class="lead">
            {methods.length ? tp('onboarding.done.textOne', 'onboarding.done.textOther', methods.length) : t('onboarding.done.none')}
          </p>
          <p class="note">{t('onboarding.done.later')}</p>
          <div class="actions">
            <button type="button" class="cta" onclick={onFinish}>{t('onboarding.finish')}</button>
          </div>
        {/if}
      </div>
    {/key}
  </div>

  <p class="visually-hidden" role="status" aria-live="polite">{announce}</p>
</section>

<style>
  .onboarding {
    position: relative;
    overflow: hidden;
    width: min(100%, 34rem);
    margin: .5rem auto 0;
    padding: clamp(1.25rem, 5vw, 2.25rem);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 1.1rem;
    box-shadow: 0 1px 2px rgb(0 0 0 / .04), 0 18px 40px -24px color-mix(in srgb, var(--primary) 45%, transparent);
  }
  /* Halo de la couleur du thème, qui dérive lentement derrière le contenu. */
  .glow {
    position: absolute;
    inset: -40% -30% auto auto;
    width: 22rem;
    height: 22rem;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--primary) 22%, transparent), transparent 70%);
    animation: drift 14s ease-in-out infinite alternate;
    pointer-events: none;
  }
  .progress { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1.25rem; }
  .progress ol { display: flex; gap: .4rem; margin: 0; padding: 0; list-style: none; }
  .progress li {
    width: .5rem;
    height: .5rem;
    border-radius: 999px;
    background: var(--border);
    transition: width .35s cubic-bezier(.2, .8, .2, 1), background-color .35s;
  }
  .progress li.passed { background: color-mix(in srgb, var(--primary) 55%, var(--border)); }
  .progress li.active { width: 1.75rem; background: var(--primary); }
  .skip { min-height: 2.75rem; padding-inline: .25rem; font-weight: 600; }

  /* Les étapes partagent la même case : l'une sort pendant que l'autre entre, sans saut de hauteur. */
  .stage { position: relative; display: grid; }
  .step { grid-area: 1 / 1; display: grid; gap: .9rem; align-content: start; }
  h2 { font-size: clamp(1.45rem, 4.5vw, 1.85rem); line-height: 1.15; margin: 0; outline: none; }
  .lead { margin: 0; color: var(--muted); font-size: 1.02rem; line-height: 1.5; }
  .note { margin: 0; color: var(--muted); font-size: .92rem; }
  .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .6rem; margin-top: .5rem; }
  .cta { min-width: 9rem; transition: transform .18s ease, box-shadow .18s ease; }
  .cta:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 8px 18px -10px var(--primary); }
  .cta:active:not(:disabled) { transform: translateY(0); }

  .art { display: grid; place-items: center; margin-bottom: .25rem; }
  .art svg { width: min(11rem, 55%); height: auto; overflow: visible; }

  /* Bienvenue : un petit calendrier dont les jours apparaissent, les échéances pulsent. */
  .calendar .sheet { fill: var(--surface); stroke: var(--border); stroke-width: 2; }
  .calendar .band, .calendar .band-fill { fill: var(--primary); }
  .calendar .ring { fill: var(--surface); stroke: var(--primary); stroke-width: 3; }
  .calendar .day {
    fill: var(--border);
    transform-box: fill-box;
    transform-origin: center;
    animation: pop .45s cubic-bezier(.3, 1.6, .5, 1) both;
    animation-delay: calc(.25s + var(--i) * 45ms);
  }
  .calendar .day.due {
    fill: var(--primary);
    animation: pop .45s cubic-bezier(.3, 1.6, .5, 1) both, pulse 2.4s ease-in-out 1.2s infinite;
    animation-delay: calc(.25s + var(--i) * 45ms), calc(1.2s + var(--i) * 120ms);
  }
  .calendar { animation: float 5s ease-in-out infinite; }

  .promises { display: grid; gap: .5rem; margin: .25rem 0 0; padding: 0; list-style: none; }
  .promises li {
    position: relative;
    padding-left: 1.6rem;
    animation: rise .5s cubic-bezier(.2, .8, .2, 1) both;
    animation-delay: calc(.45s + var(--i) * 90ms);
  }
  /* Une coche dans une pastille : une promesse, pas une case à cocher. */
  .promises li::before {
    content: '✓';
    position: absolute;
    left: 0;
    top: .15em;
    display: grid;
    place-items: center;
    width: 1.15rem;
    height: 1.15rem;
    border-radius: 50%;
    background: var(--tint);
    color: var(--accent);
    font-size: .72rem;
    font-weight: 700;
  }

  /* Moyens de paiement */
  .add { display: grid; gap: .35rem; }
  .add label { display: block; }
  .add-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .5rem; }
  .suggestions { display: flex; flex-wrap: wrap; gap: .45rem; }
  .suggestion {
    min-height: var(--control);
    padding: .35rem .8rem;
    border-radius: 999px;
    background: var(--tint);
    color: var(--accent);
    border-color: var(--tint-border);
    font-weight: 600;
    animation: rise .4s cubic-bezier(.2, .8, .2, 1) both;
    animation-delay: calc(var(--i) * 50ms);
    transition: transform .15s ease, border-color .15s ease;
  }
  .suggestion:hover:not(:disabled) { transform: translateY(-2px); border-color: var(--primary); }
  .added { display: grid; gap: .45rem; margin: 0; padding: 0; list-style: none; }
  .added li {
    display: flex;
    align-items: center;
    gap: .65rem;
    padding: .35rem .35rem .35rem .8rem;
    border: 1px solid var(--border);
    border-radius: .7rem;
    background: var(--surface);
  }
  .dot { width: .6rem; height: .6rem; flex: none; border-radius: 50%; background: var(--primary); box-shadow: 0 0 0 4px var(--tint); }
  .label { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
  .remove {
    width: 2.75rem;
    padding: 0;
    flex: none;
    background: transparent;
    color: var(--muted);
    border-color: transparent;
    font-size: 1.35rem;
    line-height: 1;
  }
  .remove:hover:not(:disabled) { color: var(--error); }
  .empty { margin: 0; color: var(--muted); font-style: italic; }
  .error { margin: 0; }

  /* C'est prêt : le disque se pose, la coche se trace, quelques éclats partent autour. */
  .check .disc { fill: var(--primary); transform-box: fill-box; transform-origin: center; animation: pop .5s cubic-bezier(.3, 1.6, .5, 1) .15s both; }
  .check .tick {
    fill: none;
    stroke: var(--on-primary);
    stroke-width: 7;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-dasharray: 60;
    stroke-dashoffset: 60;
    animation: draw .45s ease-out .55s forwards;
  }
  .check .spark {
    fill: var(--primary);
    opacity: 0;
    transform-box: view-box;
    transform-origin: 60px 60px;
    animation: burst .8s cubic-bezier(.2, .8, .2, 1) .5s both;
  }

  @keyframes pop { from { transform: scale(0); } to { transform: scale(1); } }
  @keyframes pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.35); } }
  @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
  @keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
  @keyframes draw { to { stroke-dashoffset: 0; } }
  @keyframes drift { from { transform: translate(0, 0) scale(1); } to { transform: translate(-3rem, 2.5rem) scale(1.15); } }
  @keyframes burst {
    0% { opacity: 0; transform: rotate(var(--a)) translateY(0) scale(.4); }
    30% { opacity: 1; }
    100% { opacity: 0; transform: rotate(var(--a)) translateY(-52px) scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .glow, .calendar, .calendar .day, .calendar .day.due, .promises li, .suggestion, .check .disc, .check .spark { animation: none; }
    .check .tick { animation: none; stroke-dashoffset: 0; }
    .progress li, .cta, .suggestion { transition: none; }
  }
</style>
