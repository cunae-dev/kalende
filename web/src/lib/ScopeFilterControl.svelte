<script module lang="ts">
  // Choix partagé par l'accueil et le bilan, relu une fois au chargement. Ici plutôt que dans un
  // module .ts : web/src/lib/*.ts est aussi compilé par l'app mobile, qui n'a pas Svelte.
  import { readScopeFilter, saveScopeFilter, type ScopeFilter } from './scope';

  let current = $state<ScopeFilter>(readScopeFilter());

  export const scopeFilter = {
    get value(): ScopeFilter {
      return current;
    },
    set(next: ScopeFilter) {
      current = next;
      saveScopeFilter(next);
    },
  };
</script>

<script lang="ts">
  // Filtre Tout / Perso / Pro (#131) : boutons radio natifs (flèches au clavier, état lu par les
  // lecteurs d'écran). Affiché seulement quand l'option pro/perso du foyer est active.
  import { t } from './i18n';
  import { scopeFilters } from './scope';

  let { name }: { name: string } = $props();
  const labels = { all: 'scope.all', personal: 'scope.personal', professional: 'scope.professional' } as const;
</script>

<fieldset class="scope-filter">
  <legend>{t('scope.legend')}</legend>
  {#each scopeFilters as value (value)}
    <label class="check-field">
      <input type="radio" {name} {value} checked={scopeFilter.value === value} onchange={() => { scopeFilter.set(value); }} />
      {t(labels[value])}
    </label>
  {/each}
</fieldset>
