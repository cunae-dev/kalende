<script lang="ts">
  // Recherche d'icône dans la bibliothèque du serveur (#81, dashboard-icons). La saisie part vers le
  // serveur Kalende seulement ; il télécharge l'icône choisie à l'enregistrement. Chaque résultat
  // montre son aperçu (#93) : une <img> servie par Kalende (route publique, cache d'un jour), jamais
  // par un site tiers. L'image est décorative : le nom du bouton reste son texte de remplacement, et
  // si un aperçu manque, seul le nom s'affiche.
  import { tick } from 'svelte';
  import { apiMessage, type KalendeApi } from './api';
  import { t } from './i18n';

  let { api, onPick }: { api: KalendeApi; onPick: (name: string) => void } = $props();

  let open = $state(false);
  let query = $state('');
  let results = $state<string[]>([]);
  // Aperçus en échec (404, 429, coupure) : on ne réessaie pas à chaque frappe, la liste reste utile.
  let missing = $state<string[]>([]);
  let searched = $state('');
  let busy = $state(false);
  let error = $state('');
  let input = $state<HTMLInputElement>();
  let toggle = $state<HTMLButtonElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  /** Nom lisible : « apple-tv-plus » devient « apple tv plus ». */
  const label = (name: string) => name.replaceAll('-', ' ');

  async function show() {
    open = !open;
    if (!open) return;
    await tick();
    input?.focus();
  }

  async function close() {
    open = false;
    await tick();
    toggle?.focus();
  }

  function onInput() {
    clearTimeout(timer);
    const q = query.trim();
    if (!q) { results = []; searched = ''; error = ''; return; }
    timer = setTimeout(() => void search(q), 250);
  }

  async function search(q: string) {
    const request = ++latest;
    busy = true;
    error = '';
    try {
      const answer = await api.searchIcons(q);
      if (request !== latest) return;
      results = answer.results.map(({ name }) => name);
      missing = [];
      searched = q;
    } catch (cause) {
      if (request === latest) error = apiMessage(cause, t('icons.searchFailed'));
    } finally {
      if (request === latest) busy = false;
    }
  }

  function onKeydown(event: KeyboardEvent) {
    // Entrée lance la recherche sans envoyer le formulaire parent ; Échap ferme.
    if (event.key === 'Enter') { event.preventDefault(); clearTimeout(timer); if (query.trim()) void search(query.trim()); }
    if (event.key === 'Escape') { event.preventDefault(); void close(); }
  }

  async function pick(name: string) {
    onPick(name);
    query = '';
    results = [];
    searched = '';
    await close();
  }
</script>

<button type="button" class="secondary compact" bind:this={toggle} aria-expanded={open} aria-controls="icon-library" onclick={show}>
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM16 16l4 4" /></svg>
  {t('icons.search')}
</button>
{#if open}
  <div class="icon-library" id="icon-library" role="group" aria-label={t('icons.search')}>
    <input type="search" bind:this={input} bind:value={query} oninput={onInput} onkeydown={onKeydown} maxlength="80"
      placeholder={t('icons.placeholder')} aria-label={t('icons.searchLabel')} aria-describedby="icon-library-help" />
    <small id="icon-library-help">{t('icons.help')}</small>
    <div aria-live="polite">
      {#if busy}<p class="choice-empty">{t('icons.searching')}</p>
      {:else if error}<p class="error">{error}</p>
      {:else if searched && results.length === 0}<p class="choice-empty">{t('chips.noResult', { query: searched })}</p>
      {/if}
    </div>
    {#if results.length}
      <ul class="icon-results">
        {#each results as name (name)}
          <li>
            <button type="button" class="secondary compact" onclick={() => pick(name)}>
              {#if !missing.includes(name)}
                <img class="icon-preview" src={api.iconPreview(name)} alt="" width="24" height="24"
                  loading="lazy" decoding="async" onerror={() => { missing = [...missing, name]; }} />
              {/if}
              {label(name)}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <button type="button" class="text-button" onclick={close}>{t('common.close')}</button>
  </div>
{/if}
