<script lang="ts">
  import { onMount } from 'svelte';
  import { apiMessage, type KalendeApi, type MonthTotal, type Occurrence } from './api';
  import { approxMoney, dateLabel, formatMoney } from './format';
  import { monthView, nextDueDay, shiftMonth } from './month-view';
  import { monthApprox } from './remainder';
  import { t, tp } from './i18n';

  let { api, today, proEnabled = false }: {
    api: KalendeApi; today: string;
    /** Option pro/perso du foyer (#105) : badge Pro sur les échéances pro du jour. */
    proEnabled?: boolean;
  } = $props();
  // Jours de la semaine dans la langue de l'interface, du lundi (1er janvier 2024) au dimanche.
  const weekdays = Array.from({ length: 7 }, (_, index) => {
    const day = `2024-01-0${index + 1}`;
    return [dateLabel(day, { weekday: 'short' }), dateLabel(day, { weekday: 'long' })];
  });

  let month = $state('');
  let selected = $state('');
  let occurrences = $state<Occurrence[]>([]);
  let total = $state<MonthTotal | null>(null);
  let loading = $state(true);
  let error = $state('');
  let latestRequest = 0;
  let view = $derived(month ? monthView(month) : null);
  // « ≈ » sur la seule ligne dont un montant est converti (#137).
  let approx = $derived(total ? monthApprox(total) : null);

  let grouped = $derived.by(() => {
    const days: Record<string, Occurrence[]> = {};
    for (const item of occurrences) {
      const entries = days[item.date] ?? [];
      entries.push(item);
      days[item.date] = entries;
    }
    return days;
  });
  let dayItems = $derived(selected ? grouped[selected] ?? [] : []);
  // Total du jour dans la devise du foyer (#82) : converti au dernier taux ; sans taux, laissé de côté et signalé.
  let dayExpenses = $derived(dayItems.filter((item) => item.direction === 'expense'));
  let dayTotal = $derived(dayExpenses.reduce((sum, item) => sum + (item.householdAmountCents ?? 0), 0));
  let dayApprox = $derived(dayExpenses.some((item) => item.currency !== total?.currency));
  let dayMissing = $derived(dayItems.some((item) => item.householdAmountCents === null));
  let grid = $state<HTMLTableElement>();
  // Nom d'un jour : il reprend d'abord ce qui est affiché, le numéro puis le nombre d'échéances
  // (« 10, 3 échéances, décembre 2026 »), pour la commande vocale (WCAG 2.5.3, #137). Le jour de la
  // semaine est lu dans l'en-tête de colonne.
  let monthTitle = $derived(view ? dateLabel(view.from, { month: 'long', year: 'numeric' }) : '');
  const dayName = (day: string, count: number) =>
    `${tp('cal.dayLabel.one', 'cal.dayLabel.other', count, { date: String(Number(day.slice(-2))) })}, ${monthTitle}`;

  // Détail du jour (#48) : la date choisie s'affiche à côté de la grille, sans défilement.
  function choose(day: string) {
    selected = selected === day ? '' : day;
  }

  async function closeDay() {
    const day = selected;
    selected = '';
    grid?.querySelector<HTMLButtonElement>(`button[data-day="${day}"]`)?.focus();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && selected) {
      event.preventDefault();
      void closeDay();
    }
  }

  async function load(next: string) {
    const request = ++latestRequest;
    month = next;
    // Là où le détail tient à côté de la grille, il s'ouvre sur la prochaine échéance du mois en
    // cours (sinon aujourd'hui) ; sur téléphone, il ne s'ouvre qu'au clic pour ne pas masquer le mois.
    const openDetail = next === today.slice(0, 7) && matchMedia('(min-width: 52rem)').matches;
    selected = '';
    occurrences = [];
    total = null;
    loading = true;
    error = '';
    try {
      const { from, to } = monthView(next);
      const [items, [summary]] = await Promise.all([api.occurrences(from, to), api.month(next)]);
      if (!summary) throw new Error('missing month summary');
      if (request !== latestRequest) return;
      occurrences = items;
      total = summary;
      if (openDetail) selected = nextDueDay(items.map(({ date }) => date), today);
    } catch (cause) {
      if (request === latestRequest) error = apiMessage(cause, t('cal.loadFailed'));
    } finally {
      if (request === latestRequest) loading = false;
    }
  }

  onMount(() => { void load(today.slice(0, 7)); });
</script>

<section class="settings-panel calendar" aria-labelledby="calendar-title">
  <h2 id="calendar-title">{t('cal.title')}</h2>
  {#if view}
    {#if loading}<p role="status">{t('cal.loading')}</p>{/if}
    {#if error}
      <p class="error" role="alert">{error}</p>
      <button type="button" class="secondary" onclick={() => load(month)}>{t('app.retry')}</button>
    {/if}
    {#if total}
      <dl class="calendar-totals">
        <div><dt>{t('cal.expenses')}</dt><dd>{approxMoney(total.expenseCents, total.currency, !!approx?.expense)}</dd></div>
        <div><dt>{t('cal.incomes')}</dt><dd>{approxMoney(total.incomeCents, total.currency, !!approx?.income)}</dd></div>
        <div><dt>{t('summary.limit')}</dt><dd>{total.limitCents === null ? t('cal.noLimit') : formatMoney(total.limitCents, total.currency)}</dd></div>
      </dl>
      {#if total.overLimit}
        <p class="budget-alert" role="alert">{t('summary.overLimit')}</p>
      {/if}
      {#if total.approximate && total.rateDate}
        <p class="rate-note">{t('summary.rateNote', { currency: total.currency, date: dateLabel(total.rateDate) })}</p>
      {/if}
      {#if total.missingRates}
        <p class="budget-alert" role="status">{t('summary.missingRates')}</p>
      {/if}
    {/if}
    <!-- Navigation par mois (#94) : sous le bandeau des prélèvements prévus, au-dessus de la grille. -->
    <div class="calendar-navigation">
      <button type="button" class="secondary" aria-label={t('cal.previous')} onclick={() => load(shiftMonth(month, -1))}>‹</button>
      <h3 aria-live="polite">{monthTitle}</h3>
      <button type="button" class="secondary" aria-label={t('cal.next')} onclick={() => load(shiftMonth(month, 1))}>›</button>
      {#if month !== today.slice(0, 7)}
        <button type="button" class="secondary" onclick={() => load(today.slice(0, 7))}>{t('cal.current')}</button>
      {/if}
    </div>
    {#if total}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="calendar-body" onkeydown={onKeydown}>
        <table class="calendar-grid" aria-label={t('cal.days')} bind:this={grid}>
          <thead>
            <tr>{#each weekdays as [short, full] (full)}<th scope="col" aria-label={full}>{short}</th>{/each}</tr>
          </thead>
          <tbody>
            {#each view.weeks as week, row (row)}
              <tr>
                {#each week as day, column (column)}
                  <td>
                    {#if day}
                      {@const count = grouped[day]?.length ?? 0}
                      <button type="button" class="secondary" class:due={count > 0} data-day={day} aria-controls="day-detail"
                        aria-label={dayName(day, count)}
                        aria-current={day === today ? 'date' : undefined}
                        aria-pressed={selected === day} onclick={() => choose(day)}>
                        <span>{Number(day.slice(-2))}</span>
                        {#if count}<small>{count}</small>{/if}
                      </button>
                    {/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
        <section class="day-detail" class:open={!!selected} id="day-detail" aria-labelledby="day-title" aria-live="polite">
          {#if selected}
            <div class="day-detail-head">
              <h3 id="day-title">{dateLabel(selected, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
              <button type="button" class="text-button" onclick={closeDay} aria-label={t('cal.closeDay')}>{t('common.close')}</button>
            </div>
            {#if dayItems.length}
              <ul>
                {#each dayItems as item (item.entryId)}
                  <li class:pro={proEnabled && item.professional}>
                    <span>{item.name}{#if proEnabled && item.professional} <span class="pro-badge">{t('pro.badge')}</span>{/if}<small>{item.direction === 'expense' ? t('cal.expense') : t('cal.income')}</small></span>
                    <strong>{formatMoney(item.amountCents, item.currency)}
                      {#if item.currency !== total.currency}
                        <small>{item.householdAmountCents === null ? t('cal.noRate') : approxMoney(item.householdAmountCents, total.currency, true)}</small>
                      {/if}
                    </strong>
                  </li>
                {/each}
              </ul>
              {#if dayExpenses.length > 1 && dayTotal}
                <p class="day-total">{t('cal.dayTotal')} <strong>{approxMoney(dayTotal, total.currency, dayApprox)}</strong></p>
              {/if}
              {#if dayMissing}<p class="rate-note">{t('cal.dayMissing')}</p>{/if}
            {:else}
              <p class="empty-note">{t('cal.dayEmpty')}</p>
            {/if}
          {:else}
            <h3 id="day-title" class="visually-hidden">{t('cal.dayDetail')}</h3>
            <p class="empty-note">{t('cal.choose')}</p>
          {/if}
        </section>
      </div>
    {/if}
  {/if}
</section>
