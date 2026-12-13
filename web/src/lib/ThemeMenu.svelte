<script lang="ts">
  // Menu Thème de l'en-tête (#62), icône seule (#97).
  import HeaderMenu from './HeaderMenu.svelte';
  import ThemeChoices from './ThemeChoices.svelte';
  import { t } from './i18n';
</script>

<HeaderMenu id="theme-panel" label={t('theme.button')}>
  {#snippet icon()}
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.5" /><path class="filled" d="M12 3.5a8.5 8.5 0 0 1 0 17z" />
    </svg>
  {/snippet}
  <ThemeChoices prefix="menu" />
</HeaderMenu>
