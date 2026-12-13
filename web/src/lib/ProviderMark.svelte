<script lang="ts">
  // Pastille d'un abonnement (#51) : image fournie (#52), sinon logo libre du fournisseur reconnu,
  // sinon initiale du nom.
  // Décorative : le nom est toujours écrit à côté.
  import { detectProvider, initialOf } from './providers/detect';
  import { loadedLogos, loadLogos } from './providers/logo-loader';

  let { name, refused = false, src = '', tone = null, onBroken }: {
    name: string; refused?: boolean; src?: string; tone?: number | null; onBroken?: () => void;
  } = $props();

  let match = $derived(refused ? null : detectProvider(name));
  let key = $derived(match?.provider.logo);
  // Logos chargés à la demande (logo-loader.ts) ; en attendant, pastille vide plutôt qu'une initiale
  // qui clignote.
  let logos = $state(loadedLogos());
  $effect(() => {
    if (key && !logos) void loadLogos().then((all) => { logos = all; });
  });
  let path = $derived(key ? logos?.[key] : undefined);
  let waiting = $derived(!!key && !logos);
</script>

<!-- L'initiale prend la teinte de sa catégorie : trois « S » de catégories différentes se distinguent. -->
<span class="mark" class:toned={!src && !path && tone !== null} style:--tone={tone ?? undefined} aria-hidden="true" data-provider={match?.provider.name}>
  {#if src}
    <img {src} alt="" onerror={onBroken} />
  {:else if path}
    <svg viewBox="0 0 24 24" width="22" height="22" focusable="false"><path d={path} /></svg>
  {:else if !waiting}
    {initialOf(name)}
  {/if}
</span>
