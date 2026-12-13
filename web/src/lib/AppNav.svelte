<script lang="ts">
  // Menu principal (#47) : barre latérale sur ordinateur, barre en bas sur téléphone.
  import { sections, type Section } from './navigation';
  import { t } from './i18n';

  let { current, household }: { current: Section; household: string } = $props();

  // Icônes dessinées en ligne (aucune ressource chargée), décoratives : le libellé reste visible.
  const icons: Record<Section, string> = {
    accueil: 'M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z',
    revenus: 'M4 7h16v10H4zM4 10h16M8 14h3',
    calendrier: 'M5 6h14v14H5zM5 10h14M9 4v4M15 4v4',
    bilan: 'M4 20h16M7 17v-6M12 17V7M17 17v-9',
    parametres: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8',
  };
</script>

<nav class="app-nav" aria-label={t('nav.label')}>
  <!-- Doublon visuel du titre de la page (h1), masqué aux lecteurs d'écran. -->
  <p class="nav-household" aria-hidden="true">{household}</p>
  <ul>
    {#each sections as section (section.id)}
      <li>
        <a href={`#${section.id}`} aria-current={current === section.id ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <path d={icons[section.id]} />
          </svg>
          <span>{t(section.label)}</span>
        </a>
      </li>
    {/each}
  </ul>
</nav>
