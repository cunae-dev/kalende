<script lang="ts">
  // Pastille d'un abonnement : fichier choisi, sinon icône enregistrée (#52), sinon logo ou
  // initiale (#51). Chaque URL blob: est libérée dès qu'elle n'est plus affichée.
  import { untrack } from 'svelte';
  import ProviderMark from './ProviderMark.svelte';
  import { blobUrl } from './icon';
  import type { KalendeApi } from './api';

  let { api, name, id, version = null, file = null, refused = false, tone = null }: {
    api: KalendeApi;
    name: string;
    id?: string;
    version?: string | null;
    file?: File | null;
    refused?: boolean;
    /** Teinte de la catégorie pour l'initiale (revue UX du 09/12). */
    tone?: number | null;
  } = $props();

  let src = $state('');
  // Dérivés : la liste rechargée ne redemande l'image que si elle a vraiment changé.
  let chosen = $derived(file);
  let saved = $derived(id && version ? `${id} ${version}` : '');

  $effect(() => {
    const local = chosen;
    const [entry] = saved.split(' ');
    const client = untrack(() => api);
    const load = local ? async () => local : entry ? () => client.icon(entry) : null;
    if (!load) return;
    const release = blobUrl(load, (url) => { src = url; });
    return () => {
      src = '';
      release();
    };
  });
</script>

<ProviderMark {name} {refused} {src} {tone} onBroken={() => { src = ''; }} />
