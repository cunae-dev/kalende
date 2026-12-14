<script lang="ts">
  import { sortByName } from './entry-list';
  import { onMount, tick } from 'svelte';
  import { apiMessage, type Currencies, type Income, type IncomeUpdate, type KalendeApi, type Reference, type Schedule, type UserSummary } from './api';
  import { dateLabel, formatMoney, parseCents, scheduleLabel } from './format';
  import FieldFeedback from './FieldFeedback.svelte';
  import ChoiceChips from './ChoiceChips.svelte';
  import ReferenceSelect from './ReferenceSelect.svelte';
  import PeriodPicker from './PeriodPicker.svelte';
  import CurrencySelect from './CurrencySelect.svelte';
  import { intlLocale, t } from './i18n';
  import { incomeReader } from './income-reading';
  import { fieldAttributes, formValue, getFieldErrors, type FieldErrors } from './field-errors';

  let { api, admin, userId, currency, today, onSaved, proEnabled = false }: {
    api: KalendeApi; admin: boolean; userId: string; currency: string; today: string; 
    /** Rafraîchit l'accueil avec la même lecture des revenus. */
    onSaved: (incomes: Promise<Income[]>) => Promise<void>;
    /** Option pro/perso du foyer (#105). */
    proEnabled?: boolean;
  } = $props();

  const readIncomes = incomeReader({ incomes: () => api.incomes() }, (reading) => onSaved(reading));

  let incomes = $state<Income[]>([]);
  let users = $state<UserSummary[]>([]);
  let types = $state<Reference[]>([]);
  // Devises proposées à la création (#82) ; sans réponse, seule celle du foyer.
  let currencies = $state<Currencies | null>(null);
  let currencyValue = $state('');
  let loading = $state(true);
  let loadError = $state('');
  let editing = $state<Income | null>(null);
  let formOpen = $state(false);
  // Bénéficiaire en une seule liste : membres du foyer, puis prénoms sans compte déjà saisis.
  // « Nouveau… » ajoute un prénom sans compte. Par défaut : la personne qui saisit.
  let newNames = $state<string[]>([]);
  let filter = $state('');
  let form = $state<HTMLFormElement>();
  let formOpener: HTMLElement | undefined;
  let busy = $state(false);
  let error = $state('');
  let fieldErrors = $state<FieldErrors>(new Map());
  let feedback = $state('');
  let deleting = $state<Income | null>(null);
  let deleteError = $state('');
  // Suppression au clavier (#137) : la question reçoit le focus, puis « Ajouter un revenu » une fois
  // la ligne partie, ou le bouton « Supprimer » d'origine si on annule. Même motif que les abonnements.
  let deleteOpener: HTMLButtonElement | undefined;
  let addButton = $state<HTMLButtonElement>();

  async function askDelete(income: Income, from: HTMLButtonElement) {
    deleting = income;
    deleteError = '';
    deleteOpener = from;
    await tick();
    document.getElementById(`income-remove-${income.id}`)?.focus();
  }

  async function cancelDelete() {
    deleting = null;
    await tick();
    deleteOpener?.focus();
  }

  // Type de revenu ajouté depuis le formulaire (#49).
  async function createType(name: string) {
    try {
      const reference = await api.addReference('income-types', name);
      types = [...types, reference];
      return { value: reference.id, label: reference.name };
    } catch (cause) {
      throw new Error(apiMessage(cause, t('inc.typeAddFailed')), { cause });
    }
  }

  function beneficiary(income: Income) {
    return income.beneficiaryName ?? users.find(({ id }) => id === income.userId)?.displayName ?? t('inc.account');
  }

  const beneficiaryKey = (income: Income) => income.userId ? `user:${income.userId}` : `name:${income.beneficiaryName}`;
  let beneficiaryOptions = $derived([
    ...users.map((u) => ({ value: `user:${u.id}`, label: u.displayName })),
    ...[...new Set([...incomes.flatMap((i) => i.beneficiaryName ? [i.beneficiaryName] : []), ...newNames])]
      .map((n) => ({ value: `name:${n}`, label: t('inc.noAccountName', { name: n }) })),
  ]);

  async function addBeneficiary(label: string) {
    if (!newNames.includes(label)) newNames = [...newNames, label];
    return { value: `name:${label}`, label: t('inc.noAccountName', { name: label }) };
  }
  let filters = $derived([...new Map(incomes.map(income => [
    beneficiaryKey(income),
    income.userId ? beneficiary(income) : t('inc.noAccountName', { name: beneficiary(income) }),
  ]))].sort((a, b) => a[1].localeCompare(b[1], intlLocale())));
  // Tri selon la langue (revue UX du 09/12) : un nom accentué ne passe plus en fin de liste.
  let visibleIncomes = $derived(sortByName(incomes.filter((income) => !filter || beneficiaryKey(income) === filter)));

  // Premier affichage : revenus, membres, types et devises en parallèle. Les devises sont
  // facultatives : sans réponse, seule celle du foyer est proposée. Sert aussi à « Réessayer » : après
  // un enregistrement non relu, l'accueil est alors rafraîchi avec la même lecture.
  async function load() {
    loading = true;
    loadError = '';
    try {
      [incomes, users, types, currencies] = await Promise.all([
        readIncomes({ saved: false }).reading, api.users(), api.references('income-types'), api.currencies().catch(() => null),
      ]);
      keepFilter();
    } catch (cause) {
      loadError = apiMessage(cause, t('inc.loadFailed'));
    } finally {
      loading = false;
    }
  }

  // Après un ajout, une modification ou une suppression, seule la liste des revenus change (#137) :
  // les membres, les types (ajoutés sur place) et les devises restent ceux déjà lus.
  // Un échec de relecture n'annule pas l'enregistrement : il s'affiche comme un échec de chargement.
  async function refreshIncomes(reading: Promise<Income[]>) {
    try {
      incomes = await reading;
      keepFilter();
    } catch (cause) {
      loadError = apiMessage(cause, t('inc.loadFailed'));
    }
  }

  // Une seule lecture, pour cette liste et pour l'accueil ; chacun affiche son propre échec.
  async function refresh() {
    const { reading, home } = readIncomes({ saved: true });
    await Promise.all([refreshIncomes(reading), home]);
  }

  function keepFilter() {
    if (!filters.some(([key]) => key === filter)) filter = '';
  }

  async function openForm(event: MouseEvent, income: Income | null) {
    formOpener = event.currentTarget as HTMLElement;
    editing = income;
    currencyValue = income?.currency ?? currency;
    formOpen = true;
    error = '';
    fieldErrors = new Map();
    feedback = '';
    await tick();
    form?.querySelector('input')?.focus();
  }

  async function closeForm() {
    formOpen = false;
    await tick();
    formOpener?.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget as HTMLFormElement);
    const who = formValue(data, 'beneficiary');
    const input: IncomeUpdate = {
      name: formValue(data, 'name'),
      incomeTypeId: formValue(data, 'incomeTypeId'),
      endDate: formValue(data, 'endDate') || null,
      ...(proEnabled ? { professional: data.get('professional') === 'on' } : {}),
      ...(who.startsWith('user:') ? { userId: who.slice(5) } : { beneficiaryName: who.slice(5) }),
    };
    busy = true;
    error = '';
    fieldErrors = new Map();
    try {
      if (editing) {
        await api.updateIncome(editing.id, input);
      } else {
        const amountCents = parseCents(formValue(data, 'amountCents'));
        if (amountCents === null) {
          fieldErrors = new Map([['billing.amountCents', [t('inc.invalidAmount')]]]);
          return;
        }
        await api.addIncome({
          ...input,
          ...(currencyValue && currencyValue !== currency ? { currency: currencyValue } : {}),
          billing: {
            amountCents,
            schedule: {
              cycleUnit: formValue(data, 'cycleUnit') as Schedule['cycleUnit'],
              cycleInterval: Number(formValue(data, 'cycleInterval')),
              anchorDate: formValue(data, 'anchorDate'),
            },
          },
        });
      }
      feedback = editing ? t('inc.edited') : t('inc.added');
      formOpen = false;
      await refresh();
    } catch (cause) {
      error = apiMessage(cause, t('inc.saveFailed'));
      fieldErrors = getFieldErrors(cause);
    } finally {
      busy = false;
      if (!formOpen) await closeForm();
    }
  }

  async function removeIncome() {
    if (!deleting || busy || !admin) return;
    busy = true;
    deleteError = '';
    let removed = false;
    try {
      await api.deleteIncome(deleting.id);
      deleting = null;
      removed = true;
      feedback = t('inc.deleted');
      await refresh();
    } catch (cause) {
      deleteError = apiMessage(cause, t('inc.deleteFailed'));
    } finally {
      busy = false;
    }
    // La ligne a disparu : le focus va au bouton d'ajout, réactivé une fois busy retombé.
    if (removed) {
      await tick();
      addButton?.focus();
    }
  }

  onMount(() => { void load(); });
</script>

<section class="settings-panel" aria-labelledby="incomes-title">
  <div class="section-heading">
    <h2 id="incomes-title">{t('inc.title')}</h2>
    <button type="button" bind:this={addButton} onclick={(event) => openForm(event, null)} disabled={busy || loading || !!loadError}>{t('inc.add')}</button>
  </div>
  {#if loading}<p role="status">{t('inc.loading')}</p>{/if}
  {#if loadError}
    <p class="error" role="alert">{loadError}</p>
    <button type="button" class="secondary" onclick={load}>{t('app.retry')}</button>
  {:else if formOpen}
    {#key editing?.id}
      <form class="subscription-form stack" onsubmit={save} bind:this={form}>
        <h3>{editing ? t('inc.form.edit') : t('inc.form.create')}</h3>
        <fieldset class="stack" disabled={busy}>
          <label>
            {t('inc.name')}
            <input name="name" maxlength="100" value={editing?.name ?? ''} required {...fieldAttributes(fieldErrors, 'name', 'income')} />
            <FieldFeedback errors={fieldErrors} field="name" prefix="income" />
          </label>
          <div>
            <ChoiceChips name="beneficiary" legend={t('inc.beneficiary')} required addLabel={t('chips.addMasculine')}
              value={editing ? beneficiaryKey(editing) : `user:${userId}`} options={beneficiaryOptions} onCreate={addBeneficiary}
              invalid={fieldErrors.has('userId') || fieldErrors.has('beneficiaryName')}
              describedBy={fieldErrors.has('userId') ? 'income-userId-error' : fieldErrors.has('beneficiaryName') ? 'income-beneficiaryName-error' : undefined} />
            <FieldFeedback errors={fieldErrors} field="userId" prefix="income" />
            <FieldFeedback errors={fieldErrors} field="beneficiaryName" prefix="income" />
          </div>
          <div>
            <!-- Type de revenu : même liste déroulante que la catégorie et le moyen de paiement (#92). -->
            <ReferenceSelect name="incomeTypeId" legend={t('inc.type')} required addLabel={t('chips.addMasculine')} value={editing?.incomeTypeId ?? ''}
              options={types.map((t) => ({ value: t.id, label: t.name }))}
              invalid={fieldErrors.has('incomeTypeId')} describedBy={fieldErrors.has('incomeTypeId') ? 'income-incomeTypeId-error' : undefined}
              onCreate={createType} />
            <FieldFeedback errors={fieldErrors} field="incomeTypeId" prefix="income" />
          </div>
          {#if !editing}
            <label class="price-field">
              {t('inc.amount')}
              <span class="price-input">
                <input name="amountCents" inputmode="decimal" autocomplete="off" placeholder={t('money.placeholder')} required
                  {...fieldAttributes(fieldErrors, 'billing.amountCents', 'income')} />
                <CurrencySelect bind:value={currencyValue} {currencies} />
              </span>
              <FieldFeedback errors={fieldErrors} field="billing.amountCents" prefix="income" />
              <FieldFeedback errors={fieldErrors} field="currency" prefix="income" />
            </label>
            <PeriodPicker prefix="income"
              invalid={fieldErrors.has('billing.schedule.cycleInterval') || fieldErrors.has('billing.schedule.cycleUnit')} />
            <FieldFeedback errors={fieldErrors} field="billing.schedule.cycleInterval" prefix="income" />
            <FieldFeedback errors={fieldErrors} field="billing.schedule.cycleUnit" prefix="income" />
            <label>
              {t('inc.firstPayment')}
              <input type="date" name="anchorDate" value={today} required
                {...fieldAttributes(fieldErrors, 'billing.schedule.anchorDate', 'income')} />
              <FieldFeedback errors={fieldErrors} field="billing.schedule.anchorDate" prefix="income" />
            </label>
          {/if}
          <label>
            {t('sub.endDate')}
            <input type="date" name="endDate" value={editing?.endDate ?? ''}
              {...fieldAttributes(fieldErrors, 'endDate', 'income')} />
            <FieldFeedback errors={fieldErrors} field="endDate" prefix="income" />
          </label>
          {#if proEnabled}
            <!-- Pro/perso (#105) : seulement si le foyer a activé l'option ; perso par défaut. -->
            <label class="check-field pro-field">
              <input type="checkbox" name="professional" checked={editing?.professional ?? false} />
              <span class="pro-badge" aria-hidden="true">{t('pro.badge')}</span> {t('pro.incomeField')}
            </label>
          {/if}
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <div class="actions">
            <button type="submit">{busy ? t('common.saving') : t('inc.save')}</button>
            <button type="button" class="secondary" onclick={closeForm}>{t('common.cancel')}</button>
          </div>
        </fieldset>
      </form>
    {/key}
  {/if}
  {#if feedback}<p role="status">{feedback}</p>{/if}
  {#if incomes.length}
    <label>
      {t('inc.filter')}
      <select bind:value={filter}>
        <option value="">{t('inc.filterAll')}</option>
        {#each filters as [key, label] (key)}<option value={key}>{label}</option>{/each}
      </select>
    </label>
    <ul class="entry-list">
      {#each visibleIncomes as income (income.id)}
        <li class:pro={proEnabled && income.professional}>
          <div class="entry-name">
            <h3>{income.name}{#if proEnabled && income.professional} <span class="pro-badge">{t('pro.badge')}</span>{/if}</h3>
            <p>{income.beneficiaryName ? t('inc.noAccountName', { name: beneficiary(income) }) : beneficiary(income)} · {types.find(({ id }) => id === income.incomeTypeId)?.name ?? t('inc.type')}</p>
            {#if income.endDate}<p>{t('sub.endsOn', { date: dateLabel(income.endDate) })}</p>{/if}
          </div>
          <div class="entry-cost">
            {#if income.nextOccurrence}<strong>{formatMoney(income.nextOccurrence.amountCents, income.currency)}</strong>{/if}
            <p>{scheduleLabel(income.schedule)}</p>
          </div>
          <div class="entry-actions">
            <button type="button" class="secondary" aria-label={t('sub.editNamed', { name: income.name })} disabled={busy}
              onclick={(event) => openForm(event, income)}>{t('common.edit')}</button>
            {#if admin}
              <button type="button" class="text-button" aria-label={t('inc.deleteNamed', { name: income.name })} disabled={busy}
                onclick={(event) => askDelete(income, event.currentTarget)}>{t('common.delete')}</button>
            {/if}
          </div>
          {#if deleting?.id === income.id}
            <div class="entry-history stack" role="group" aria-labelledby={`income-remove-${income.id}`}>
              <p id={`income-remove-${income.id}`} tabindex="-1">{t('inc.deleteConfirm', { name: income.name })}</p>
              {#if deleteError}<p class="error" role="alert">{deleteError}</p>{/if}
              <div class="actions">
                <button type="button" disabled={busy} onclick={removeIncome}>{t('common.confirmDelete')}</button>
                <button type="button" class="secondary" disabled={busy} onclick={cancelDelete}>{t('common.cancel')}</button>
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if !loading && !loadError}
    <p class="empty-state">{t('inc.empty')}</p>
  {/if}
</section>
