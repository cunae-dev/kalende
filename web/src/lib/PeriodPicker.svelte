<script lang="ts">
  import { t, type MessageKey } from './i18n';
  // Périodicité (#49) : les cas courants en un geste, « Autre » pour « tous les N … ».
  // Le formulaire parent reçoit toujours cycleUnit et cycleInterval.
  import { untrack } from 'svelte';
  import { frequencyOf, type CycleUnit, type Frequency } from './choice';

  let { unit = 'month', interval = 1, prefix, invalid = false, describedBy }: {
    unit?: CycleUnit;
    interval?: number;
    prefix: string;
    invalid?: boolean;
    describedBy?: string;
  } = $props();

  const choices: [Frequency, MessageKey][] = [['month', 'period.month'], ['year', 'period.year'], ['week', 'period.week'], ['custom', 'period.custom']];
  const unitLabels: [CycleUnit, MessageKey][] = [['week', 'period.unit.week'], ['month', 'period.unit.month'], ['year', 'period.unit.year']];

  // Valeurs de départ seulement : ensuite, le choix appartient au formulaire.
  let frequency = $state<Frequency>(untrack(() => frequencyOf(unit, interval)));
  let customUnit = $state<CycleUnit>(untrack(() => unit));
  let customInterval = $state(untrack(() => (interval === 1 ? 2 : interval)));

  let cycleUnit = $derived(frequency === 'custom' ? customUnit : frequency);
  let cycleInterval = $derived(frequency === 'custom' ? customInterval : 1);
</script>

<fieldset class="choice" data-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}>
  <legend>{t('period.legend')}</legend>
  <div class="choice-list">
    {#each choices as [value, label] (value)}
      <label class="chip"><input type="radio" name={`${prefix}-frequency`} {value} bind:group={frequency} /><span>{t(label)}</span></label>
    {/each}
  </div>
  {#if frequency === 'custom'}
    <div class="period-custom">
      <label>
        {t('period.every')}
        <input type="number" min="1" max="120" step="1" bind:value={customInterval} required />
      </label>
      <div class="choice-list" role="radiogroup" aria-label={t('period.unit')}>
        {#each unitLabels as [value, label] (value)}
          <label class="chip"><input type="radio" name={`${prefix}-unit`} {value} bind:group={customUnit} /><span>{t(label)}</span></label>
        {/each}
      </div>
    </div>
  {/if}
  <input type="hidden" name="cycleUnit" value={cycleUnit} />
  <input type="hidden" name="cycleInterval" value={cycleInterval} />
</fieldset>
