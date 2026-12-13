<script lang="ts">
  // Devise d'un montant (#82), dans son propre encadré à côté du champ (#91) : celle du foyer en
  // premier, puis celles dont le serveur connaît le taux. Sans autre devise (taux coupés), ou quand
  // la devise ne se change plus (changement de prix, modification), elle s'affiche seulement.
  import type { Currencies } from './api';
  import { t } from './i18n';

  let { name = 'currency', value = $bindable(''), currencies, fixed = false, describedBy }: {
    name?: string;
    value?: string;
    currencies: Currencies | null;
    fixed?: boolean;
    describedBy?: string;
  } = $props();

  let codes = $derived.by(() => {
    if (!currencies) return [value];
    const others = currencies.currencies.map(({ code }) => code)
      .filter((code) => code !== currencies.householdCurrency)
      .sort((a, b) => a.localeCompare(b, 'en'));
    const list = [currencies.householdCurrency, ...others];
    // Une entrée déjà saisie dans une devise devenue sans taux reste affichable.
    return value && !list.includes(value) ? [value, ...list] : list;
  });
</script>

{#if fixed || codes.length < 2}
  <span class="currency-box currency-code" aria-hidden="true">{value}</span>
{:else}
  <span class="currency-box">
    <select class="currency-select" {name} bind:value aria-label={t('currency.label')} aria-describedby={describedBy}>
      {#each codes as code (code)}<option value={code}>{code}</option>{/each}
    </select>
  </span>
{/if}
