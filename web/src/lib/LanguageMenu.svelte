<script lang="ts">
  // Menu Langue de l'en-tête (#97), avant le menu Thème, aussi avant la connexion.
  import type { KalendeApi, User } from './api';
  import HeaderMenu from './HeaderMenu.svelte';
  import LanguageChoice from './LanguageChoice.svelte';
  import { t } from './i18n';

  let { api, onAccountChanged }: { api?: KalendeApi; onAccountChanged?: (user: User) => void } = $props();
</script>

<HeaderMenu id="language-panel" label={t('lang.legend')}>
  {#snippet icon()}
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z" />
    </svg>
  {/snippet}
  <LanguageChoice {api} {onAccountChanged} name="menu-locale" />
</HeaderMenu>
