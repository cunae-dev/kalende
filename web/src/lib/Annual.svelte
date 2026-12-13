<script lang="ts">
  // Bilan de l'année (#16) : chaque graphique répond à une question. Tous les montants viennent de
  // GET /stats/annual sans recalcul ; le web ne fait que choisir l'échelle des barres (chart.ts).
  import { untrack } from 'svelte';
  import { type AnnualStats, type KalendeApi } from './api';
  import { createAnnualLoader, visibleAnnualStats, type AnnualResult } from './annual';
  import { barPercent, monthStack, niceScale } from './chart';
  import { approxMoney, axisMoney, dateLabel, formatMoney } from './format';
  import { t } from './i18n';
  import ScopeFilterControl, { scopeFilter } from './ScopeFilterControl.svelte';
  import { effectiveScope } from './scope';

  let { api, today, proEnabled = false }: { api: KalendeApi; today: string; proEnabled?: boolean } = $props();
  // Filtre Tout / Perso / Pro (#131) : le serveur calcule le bilan du périmètre (paramètre scope).
  let filter = $derived(effectiveScope(scopeFilter.value, proEnabled));

  // svelte-ignore state_referenced_locally
  const currentYear = Number(today.slice(0, 4));
  let year = $state(currentYear);
  let result = $state<AnnualResult | null>(null);
  let names = $state(new Map<string, string>());
  let loading = $state(true);
  let error = $state('');
  const stats = $derived<AnnualStats | null>(visibleAnnualStats(result, year, filter));

  const loader = createAnnualLoader(
    (next) => {
      result = next.result;
      names = next.names;
      loading = next.loading;
      error = next.error;
    },
    () => t('annual.loadFailed'),
  );

  $effect(() => {
    const client = api;
    const target = year;
    const scope = filter;
    untrack(() => {
      void loader.load(client, target, scope);
    });
    return () => loader.cancel();
  });

  const money = (cents: number) => (stats ? formatMoney(cents, stats.currency) : '');
  const monthName = (month: string, style: 'short' | 'narrow' | 'long') =>
    dateLabel(`${month}-01`, { month: style });
  const monthScale = $derived(stats ? niceScale(Math.max(0, ...stats.byMonth.flatMap((m) => [m.expenseCents, m.incomeCents]))) : null);
  const categoryTop = $derived(stats?.byCategory.reduce((max, c) => Math.max(max, c.expenseCents), 0) ?? 0);
  // Année en cours ou à venir : les échéances futures sont comptées (estimation).
  const estimate = $derived(!!stats && stats.year >= Number(stats.computedOn.slice(0, 4)));
  const categoryName = (id: string | null) => (id ? names.get(id) ?? t('annual.unknownCategory') : t('annual.noCategory'));
</script>

<section class="annual" aria-labelledby="annual-title" aria-busy={loading}>
  <div class="annual-head">
    <h2 id="annual-title">{t('annual.title', { year })}</h2>
    <div class="annual-years" role="group" aria-label={t('annual.yearNav')}>
      <button type="button" class="secondary compact" onclick={() => year--}>
        <span aria-hidden="true">‹</span> {year - 1}
      </button>
      {#if year !== currentYear}
        <button type="button" class="secondary compact" onclick={() => (year = currentYear)}>{t('annual.thisYear')}</button>
      {/if}
      <button type="button" class="secondary compact" onclick={() => year++}>
        {year + 1} <span aria-hidden="true">›</span>
      </button>
    </div>
  </div>
  {#if proEnabled}<ScopeFilterControl name="scope-annual" />{/if}

  {#if error}
    <div class="load-error">
      <p class="error" role="alert">{error}</p>
      <button type="button" class="secondary" onclick={() => void loader.load(api, year, filter)}>{t('app.retry')}</button>
    </div>
  {:else if loading && !stats}
    <p role="status">{t('annual.loading')}</p>
  {/if}

  {#if stats}
    <div class="annual-totals">
      <div>
        <p class="annual-label">{t('annual.expenses')}</p>
        <p class="annual-amount">{approxMoney(stats.expenseCents, stats.currency, stats.expenseApproximate)}</p>
        <p class="annual-previous">{t('annual.previous', { year: stats.previousYear.year, amount: money(stats.previousYear.expenseCents) })}</p>
        {#if stats.byScope && filter === 'all'}
          <p class="annual-scope">{t('pro.split', { personal: money(stats.byScope.personal.expenseCents), professional: money(stats.byScope.professional.expenseCents) })}</p>
        {/if}
      </div>
      <div>
        <p class="annual-label">{t('annual.incomes')}</p>
        <p class="annual-amount">{approxMoney(stats.incomeCents, stats.currency, stats.incomeApproximate)}</p>
        <p class="annual-previous">{t('annual.previous', { year: stats.previousYear.year, amount: money(stats.previousYear.incomeCents) })}</p>
        {#if stats.byScope && filter === 'all'}
          <p class="annual-scope">{t('pro.split', { personal: money(stats.byScope.personal.incomeCents), professional: money(stats.byScope.professional.incomeCents) })}</p>
        {/if}
      </div>
    </div>
    <div class="annual-notes">
      {#if estimate}<p>{t('annual.estimate', { date: dateLabel(stats.computedOn) })}</p>{/if}
      {#if stats.approximate && stats.rateDate}<p>{t('summary.rateNote', { date: dateLabel(stats.rateDate), currency: stats.currency })}</p>{/if}
      {#if stats.missingRates}<p class="budget-alert" role="status">{t('summary.missingRates')}</p>{/if}
    </div>

    <figure class="chart" aria-labelledby="chart-months-title">
      <figcaption id="chart-months-title">{t('annual.byMonth')}</figcaption>
      <!-- Revue UX du 09/12 : une colonne par mois, haute comme ses revenus ; les dépenses en bas et
           ce qui reste au-dessus, pour lire l'écart d'un coup d'œil. -->
      <ul class="chart-legend" aria-hidden="true">
        <li><span class="key key-expense"></span>{t('annual.expenses')}</li>
        <li><span class="key key-income"></span>{t('annual.remainder')}</li>
        {#if stats.byMonth.some((m) => m.expenseCents > m.incomeCents)}<li><span class="key key-over"></span>{t('annual.over')}</li>{/if}
      </ul>
      <p class="chart-hint">{t('annual.stackHint')}</p>
      {#if monthScale && monthScale.top > 0}
        <div class="month-chart" aria-hidden="true">
          <div class="month-grid">
            {#each monthScale.ticks as tick (tick)}
              <span style:bottom={`${barPercent(tick, monthScale.top)}%`}>{axisMoney(tick, stats.currency)}</span>
            {/each}
          </div>
          <ol class="month-bars">
            {#each stats.byMonth as m (m.month)}
              {@const stack = monthStack(m.expenseCents, m.incomeCents)}
              <li title={t('annual.monthTitle', { month: monthName(m.month, 'long'), expense: money(m.expenseCents), income: money(m.incomeCents), remainder: money(stack.remainder) })}>
                <div class="bar-stack">
                  <span class="bar bar-over" style:height={`${barPercent(stack.over, monthScale.top)}%`}></span>
                  <span class="bar bar-income" style:height={`${barPercent(stack.left, monthScale.top)}%`}></span>
                  <span class="bar bar-expense" style:height={`${barPercent(stack.spent, monthScale.top)}%`}></span>
                </div>
                <span class="month-name"><span class="wide">{monthName(m.month, 'short')}</span><span class="narrow">{monthName(m.month, 'narrow')}</span></span>
              </li>
            {/each}
          </ol>
        </div>
      {:else}
        <p class="empty-note">{t('annual.empty')}</p>
      {/if}
      <details class="chart-table">
        <summary>{t('annual.showNumbers')}</summary>
        <table>
          <thead><tr><th scope="col">{t('annual.month')}</th><th scope="col">{t('annual.expenses')}</th><th scope="col">{t('annual.incomes')}</th><th scope="col">{t('annual.remainder')}</th></tr></thead>
          <tbody>
            {#each stats.byMonth as m (m.month)}
              <tr><th scope="row">{monthName(m.month, 'long')}</th><td>{money(m.expenseCents)}</td><td>{money(m.incomeCents)}</td><td>{money(m.incomeCents - m.expenseCents)}</td></tr>
            {/each}
          </tbody>
        </table>
      </details>
    </figure>

    <figure class="chart" aria-labelledby="chart-categories-title">
      <figcaption id="chart-categories-title">{t('annual.byCategory')}</figcaption>
      {#if stats.byCategory.length}
        <ul class="category-bars">
          {#each stats.byCategory as c (c.categoryId ?? 'none')}
            <li>
              <span class="category-name">{categoryName(c.categoryId)}</span>
              <span class="category-amount">{money(c.expenseCents)}</span>
              <span class="category-track" aria-hidden="true"><span class="bar bar-expense" style:width={`${barPercent(c.expenseCents, categoryTop)}%`}></span></span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty-note">{t('annual.empty')}</p>
      {/if}
    </figure>
  {/if}
</section>
