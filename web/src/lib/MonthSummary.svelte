<script lang="ts">
  // Carte récap du mois (#101, maquette B) : les dépenses rapportées à la limite du foyer, dans une
  // jauge. L'état se lit sans la couleur (icône et texte) ; la limite se règle toujours d'ici.
  // ‹ › changent le mois affiché (#109), indépendamment du calendrier ; le mois courant reste
  // celui de l'accueil, rafraîchi par la page.
  import { tick, untrack } from 'svelte';
  import FieldFeedback from './FieldFeedback.svelte';
  import { t } from './i18n';
  import { fieldAttributes, getFieldErrors, type FieldErrors } from './field-errors';
  import { apiMessage, type Household, type KalendeApi, type MonthTotal } from './api';
  import { approxMoney, dateLabel, formatMoney, inputMoney, parseCents } from './format';
  import { canGo, emptyMonth, monthBounds, stepMonth } from './month-nav';
  import { limitedExpense, monthApprox, monthRemainder, monthToRefresh } from './remainder';
  import { monthFigures, type ScopeFilter } from './scope';

  let { api, household, month: currentMonth, admin, onSaved, startDates = [], scope: filter = 'all' }: {
    api: KalendeApi;
    household: Household;
    /** Mois courant, chargé par la page. */
    month: MonthTotal;
    admin: boolean;
    onSaved: () => Promise<void>;
    /** Dates de début des abonnements et revenus : borne du retour en arrière. */
    startDates?: readonly string[];
    /** Filtre Tout / Perso / Pro (#131) ; « all » quand l'option pro/perso est coupée. */
    scope?: ScopeFilter;
  } = $props();

  let bounds = $derived(monthBounds(currentMonth.month, startDates));
  // Mois choisi ; null = mois courant, qui suit les rafraîchissements de la page.
  let shown = $state<string | null>(null);
  let other = $state<MonthTotal | null>(null);
  let monthLoading = $state(false);
  let monthError = $state('');
  let announce = $state('');
  let request = 0;
  // Mois visé (titre, flèches) ; les chiffres restent ceux du mois précédent, grisés, le temps du chargement.
  let target = $derived(shown ?? currentMonth.month);
  let month = $derived(shown === null ? currentMonth : other ?? currentMonth);
  // Chiffres du périmètre affiché (#131), tels que calculés par le serveur.
  let figures = $derived(monthFigures(month, filter));
  let proOnly = $derived(filter === 'professional' && !!month.byScope);
  let remainder = $derived(monthRemainder(figures));
  // « ≈ » sur la seule ligne dont un montant est converti (#137).
  let approx = $derived(monthApprox(month));
  let monthName = $derived(dateLabel(`${target}-01`, { month: 'long', year: 'numeric' }));

  async function load(wanted: string) {
    const ticket = ++request;
    monthLoading = true;
    monthError = '';
    try {
      const [answer] = await api.month(wanted);
      if (ticket === request) other = answer ?? emptyMonth(wanted, currentMonth.currency, currentMonth.limitCents);
    } catch (cause) {
      if (ticket === request) monthError = apiMessage(cause, t('summary.monthFailed'));
    } finally {
      if (ticket === request) monthLoading = false;
    }
  }

  async function showMonth(next: string) {
    const isCurrent = next === currentMonth.month;
    shown = isCurrent ? null : next;
    editingLimit = false;
    announce = t('summary.monthShown', { month: dateLabel(`${next}-01`, { month: 'long', year: 'numeric' }) });
    if (isCurrent) {
      request++;
      monthLoading = false;
      monthError = '';
    } else {
      await load(next);
    }
  }

  // La page recharge le mois courant après chaque ajout ou suppression : l'autre mois affiché est
  // relu aussi, sinon il garde ses anciens totaux (#137). Rien à relire au premier affichage.
  $effect(() => {
    const wanted = monthToRefresh(untrack(() => shown), currentMonth.month);
    if (wanted) untrack(() => load(wanted));
  });

  function go(delta: -1 | 1) {
    if (!canGo(target, delta, bounds)) return;
    void showMonth(stepMonth(target, delta, bounds));
  }

  let busy = $state(false);
  let error = $state('');
  let fieldErrors = $state<FieldErrors>(new Map());
  let feedback = $state('');
  // Le formulaire de limite s'ouvre à la demande : le résumé reste un bandeau court.
  let editingLimit = $state(false);
  let limitInput = $state<HTMLInputElement>();
  let limitOpener = $state<HTMLButtonElement>();
  let title = $state<HTMLHeadingElement>();

  let limit = $derived(month.limitCents);
  // Pro/perso (#105) : la limite ne porte que sur le perso ; le pro est affiché à part, sans limite.
  let scope = $derived(month.byScope ?? null);
  let gaugeExpense = $derived(limitedExpense(month));
  // Part de la limite consommée ; une limite à zéro ne divise pas, elle est simplement atteinte.
  let percent = $derived.by(() => {
    if (limit === null) return 0;
    if (limit <= 0) return gaugeExpense > 0 ? 100 : 0;
    return Math.min(Math.round((gaugeExpense / limit) * 100), 100);
  });
  let limitLabel = $derived(limit === null ? '' : formatMoney(limit, month.currency));
  let state_ = $derived(month.overLimit ? t('summary.overLimitShort') : t('summary.underLimit'));

  async function openLimit() {
    editingLimit = true;
    feedback = '';
    await tick();
    limitInput?.focus();
  }

  async function closeLimit() {
    editingLimit = false;
    error = '';
    fieldErrors = new Map();
    await tick();
    // Le bouton disparaît pendant la saisie : on revient au titre pour ne pas perdre le focus.
    (limitOpener?.isConnected ? limitOpener : title)?.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    error = '';
    fieldErrors = new Map();
    feedback = '';
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const input = String(form.get('limit') ?? '').trim();
    const limit = parseCents(input);
    if (input && limit === null) {
      error = t('summary.invalidAmount');
      return;
    }

    busy = true;
    try {
      await api.setLimit(limit);
      feedback = limit === null ? t('summary.limitRemoved') : t('summary.limitSaved');
      await onSaved();
      await closeLimit();
    } catch (cause) {
      fieldErrors = getFieldErrors(cause);
      error = apiMessage(cause, t('summary.saveFailed'));
    } finally {
      busy = false;
    }
  }
</script>

<!-- Carte récap (#101) : dépenses du mois rapportées à la limite, revenus en second plan. -->
<section class="summary" aria-labelledby="month-title">
  <div class="summary-head">
    <div class="month-nav">
      <!-- aria-disabled plutôt que disabled : le focus reste sur la flèche arrivée en bout de course. -->
      <button type="button" class="secondary compact month-step" aria-label={t('summary.previousMonth')}
        aria-disabled={!canGo(target, -1, bounds)} onclick={() => go(-1)}>
        <span aria-hidden="true">‹</span>
      </button>
      <h2 id="month-title" bind:this={title} tabindex="-1">{monthName}</h2>
      <button type="button" class="secondary compact month-step" aria-label={t('summary.nextMonth')}
        aria-disabled={!canGo(target, 1, bounds)} onclick={() => go(1)}>
        <span aria-hidden="true">›</span>
      </button>
    </div>
    <div class="summary-links">
      {#if shown}
        <!-- Le bouton disparaît sur le mois courant : le focus passe au titre du mois. -->
        <button type="button" class="text-button" onclick={async () => { await showMonth(currentMonth.month); await tick(); title?.focus(); }}>{t('summary.thisMonth')}</button>
      {/if}
    </div>
  </div>

  <p class="visually-hidden" role="status">{announce}</p>
  {#if monthError}
    <div class="load-error">
      <p class="error" role="alert">{monthError}</p>
      <button type="button" class="secondary compact" onclick={() => shown && load(shown)}>{t('app.retry')}</button>
    </div>
  {/if}

  <div class="summary-main" aria-busy={monthLoading} class:stale={monthLoading}>
    <p class="summary-label" id="expense-label">{proOnly ? t('pro.monthLine') : scope ? t('pro.personalExpense') : t('summary.expense')}</p>
    <p class="month-total">
      {approxMoney(proOnly ? figures.expenseCents : gaugeExpense, month.currency, approx.expense)}
      {#if limit !== null && !proOnly}<span class="summary-limit">{t('summary.outOf', { limit: limitLabel })}</span>{/if}
    </p>
    {#if proOnly}
      <p class="summary-note">{t('scope.proNoLimit')}</p>
    {:else if limit === null}
      <p class="summary-note">{t('summary.noLimit')}</p>
    {:else}
      <div class="gauge" class:over={month.overLimit} role="progressbar" aria-labelledby="expense-label"
        aria-valuemin="0" aria-valuemax={limit} aria-valuenow={Math.min(gaugeExpense, limit)}
        aria-valuetext={`${t('summary.outOf', { limit: limitLabel })} — ${state_}`}>
        <span class="gauge-fill" style:width={`${percent}%`}></span>
      </div>
      <p class="gauge-state" class:over={month.overLimit} role={month.overLimit ? 'alert' : undefined}>
        <span aria-hidden="true">{month.overLimit ? '⚠' : '✓'}</span>
        {state_}
      </p>
    {/if}
    {#if admin && !editingLimit}
      <!-- Sous la jauge (revue UX du 09/12) : sur mobile, le lien ne coupe plus le mois de son montant. -->
      <button type="button" class="text-button limit-link" bind:this={limitOpener} aria-expanded={editingLimit} onclick={openLimit}>
        {limit === null ? t('summary.setLimit') : t('summary.editLimit')}
      </button>
    {/if}
  </div>

  {#if admin && editingLimit}
    <form onsubmit={save} class="stack limit-form">
      <fieldset disabled={busy} class="stack">
        <label>
          {t('summary.limitField', { currency: household.currency })}
          <input inputmode="decimal" name="limit" bind:this={limitInput} value={inputMoney(household.monthlyLimitCents)}
            aria-describedby="limit-help" {...fieldAttributes(fieldErrors, 'monthlyLimitCents', 'limit')} />
          <FieldFeedback errors={fieldErrors} field="monthlyLimitCents" prefix="limit" />
        </label>
        <small id="limit-help">{t('summary.limitHelp')}</small>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <div class="actions">
          <button type="submit" class="compact">{busy ? t('summary.saving') : t('summary.saveLimit')}</button>
          <button type="button" class="secondary compact" onclick={closeLimit}>{t('summary.cancel')}</button>
        </div>
      </fieldset>
    </form>
  {/if}
  {#if feedback}<p role="status">{feedback}</p>{/if}

  {#if scope && filter === 'all'}
    <p class="summary-pro"><span class="pro-badge">{t('pro.badge')}</span>
      {t('pro.monthLine')} <strong>{approxMoney(scope.professional.expenseCents, month.currency, approx.expense)}</strong>
      <span class="summary-note">{t('pro.noLimit')}</span></p>
  {/if}

  <!-- Revenus prévus, puis ce qui reste une fois les charges récurrentes du mois payées : tout le foyer,
       ou le seul périmètre filtré (#131). -->
  <dl class="summary-income">
    <div>
      <dt>{t('summary.incomeLine')}</dt>
      <dd>{approxMoney(figures.incomeCents, month.currency, approx.income)}</dd>
    </div>
    <div class="summary-remainder" class:negative={remainder.state === 'negative'}>
      <dt>{t('summary.remainder')}</dt>
      <dd>
        {approxMoney(remainder.cents, month.currency, approx.remainder)}
        {#if remainder.state === 'negative'}<span class="remainder-note">{t('summary.remainderNegative')}</span>{/if}
      </dd>
    </div>
  </dl>

  {#if month.approximate || month.missingRates}
    <!-- Conversion (#82) : date du taux et montants laissés de côté faute de taux. -->
    <div class="summary-rates">
      {#if month.approximate && month.rateDate}
        <p>{t('summary.rateNote', { date: dateLabel(month.rateDate), currency: month.currency })}</p>
      {/if}
      {#if month.missingRates}
        <p class="budget-alert" role="status">{t('summary.missingRates')}</p>
      {/if}
    </div>
  {/if}
</section>
