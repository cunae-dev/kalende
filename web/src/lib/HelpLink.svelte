<script lang="ts">
  // Bouton « ? » de l'en-tête : ouvre la documentation dans la langue de l'interface.
  // Adresses écrites en entier : liens externes, hors du routeur de l'app (règle svelte/no-navigation-without-resolve).
  import { locale, t } from './i18n';
</script>

<a class="icon-button help-link" href={locale() === 'en' ? 'https://doc.kalende.fr/en/' : 'https://doc.kalende.fr/'} target="_blank" rel="noopener" title={t('header.help')}
  aria-label={t('header.helpLabel')}>
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.4a2.5 2.5 0 0 1 4.85.85c0 1.7-2.45 2.2-2.45 3.6" /><circle class="filled" cx="12" cy="16.9" r=".95" />
  </svg>
</a>
