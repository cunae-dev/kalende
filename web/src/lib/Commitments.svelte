<script lang="ts">
  import ReferenceSelect from './ReferenceSelect.svelte';
  import PeriodPicker from './PeriodPicker.svelte';
  import CurrencySelect from './CurrencySelect.svelte';
  import IconLibrary from './IconLibrary.svelte';
  import { t } from './i18n';
  import CommitmentMark from './CommitmentMark.svelte';
  import RowMenu from './RowMenu.svelte';
  import CommitmentHistory from './CommitmentHistory.svelte';
  import { ICON_ACCEPT, iconType } from './icon';
  import { categoryAfterSuggestion, detectProvider, suggestedCategoryId } from './providers/detect';
  import { isRefused, readRefusals, saveRefusal } from './providers/refusals';
  import FieldFeedback from './FieldFeedback.svelte';
  import { fieldAttributes, getFieldErrors, type FieldErrors } from './field-errors';
  import { onMount, tick } from 'svelte';
  import { apiMessage, type Commitment, type Currencies, type KalendeApi, type Reference, type Revision, type Schedule } from './api';
  import { dateLabel, formatMoney, inputMoney, parseCents, scheduleLabel } from './format';
  import { readViewMode, saveViewMode, toggleView, type ViewMode } from './view-mode';
  import { inScope, type ScopeFilter } from './scope';
  import { categoryTone, shownAmount, splitEnded } from './entry-list';

  let { api, admin, commitments, currency, today, onSaved, iconLibrary = false, demo = false, proEnabled = false, scope = 'all' }: {
    api: KalendeApi;
    admin: boolean;
    /** Bibliothèque d'icônes active sur le serveur (#81). */
    iconLibrary?: boolean;
    /** Démo (#65) : l'envoi d'une image est refusé, la bibliothèque reste possible. */
    demo?: boolean;
    commitments: Commitment[];
    /** Option pro/perso du foyer (#105). */
    proEnabled?: boolean;
    /** Filtre Tout / Perso / Pro (#131) : seules les lignes du périmètre sont listées. */
    scope?: ScopeFilter;
    currency: string;
    today: string;
    onSaved: () => Promise<void>;
  } = $props();

  type FormMode = 'create' | 'edit' | 'revision' | 'correction';
  let mode = $state<FormMode | null>(null);
  let selected = $state<Commitment | null>(null);
  let correction = $state<Revision | null>(null);
  // Une seule action par ligne (#109) : menu « ⋯ », historique affiché à la demande, suppression confirmée.
  type RowAction = 'edit' | 'history' | 'revision' | 'delete';
  let historyOpen = $state<string[]>([]);
  let removingEntry = $state<Commitment | null>(null);
  let removeEntryError = $state('');
  let removeOpener: HTMLButtonElement | undefined;

  function rowItems(commitment: Commitment) {
    const items: { id: RowAction; label: string; danger?: boolean }[] = [
      { id: 'edit', label: t('common.edit') },
      { id: 'revision', label: t('sub.form.revision') },
      { id: 'history', label: historyOpen.includes(commitment.id) ? t('sub.detailsHide') : t('sub.details') },
    ];
    if (admin) items.push({ id: 'delete', label: t('common.delete'), danger: true });
    return items;
  }

  async function onRowAction(commitment: Commitment, action: RowAction, from: HTMLButtonElement) {
    if (action === 'edit' || action === 'revision') {
      await openForm(from, action, commitment);
    } else if (action === 'history') {
      const shown = historyOpen.includes(commitment.id);
      historyOpen = shown ? historyOpen.filter((id) => id !== commitment.id) : [...historyOpen, commitment.id];
      from.focus();
    } else {
      removingEntry = commitment;
      removeEntryError = '';
      removeOpener = from;
      await tick();
      document.getElementById(`remove-${commitment.id}`)?.focus();
    }
  }

  async function cancelRemoveEntry() {
    removingEntry = null;
    await tick();
    removeOpener?.focus();
  }

  async function removeEntry() {
    if (!admin || !removingEntry || busy) return;
    const entry = removingEntry;
    busy = true;
    removeEntryError = '';
    let removed = false;
    try {
      await api.deleteCommitment(entry.id);
      removingEntry = null;
      removed = true;
      feedback = t('sub.deleted', { name: entry.name });
      await onSaved();
    } catch (cause) {
      removeEntryError = apiMessage(cause, t('sub.deleteFailed'));
    } finally {
      busy = false;
    }
    // La ligne a disparu : le focus va au bouton d'ajout, réactivé une fois busy retombé.
    if (removed) {
      await tick();
      addButton?.focus();
    }
  }
  // Devises proposées à la création (#82) ; sans réponse, seule celle du foyer.
  let currencies = $state<Currencies | null>(null);
  let currencyValue = $state('');
  let firstRevision = $derived(!!correction && selected?.revisions[0]?.id === correction.id);
  let categories = $state<Reference[]>([]);
  let paymentMethods = $state<Reference[]>([]);
  let referencesReady = $state(false);
  let referencesError = $state('');
  let changeSchedule = $state(false);
  let form = $state<HTMLFormElement>();
  let addButton = $state<HTMLButtonElement>();
  let opener: HTMLButtonElement | undefined;
  let busy = $state(false);
  let error = $state('');
  let fieldErrors = $state<FieldErrors>(new Map());
  let feedback = $state('');

  // Fournisseur reconnu dans le nom (#51).
  let draftName = $state('');
  let categoryValue = $state('');
  // Vrai dès que la catégorie vient de la personne ou d'un abonnement enregistré.
  let categoryChosen = $state(false);
  let refusedName = $state(false);
  let refusals = $state(readRefusals());
  let match = $derived(detectProvider(draftName));
  // Affichage en liste ou en grille (#95) : choix de l'appareil, lu au montage.
  let viewMode = $state<ViewMode>('list');
  let shown = $derived(scope === 'all' ? commitments : commitments.filter((commitment) => inScope(commitment, scope)));
  let groups = $derived(splitEnded(shown));
  // Date courte sur la deuxième ligne : sans l'année quand c'est celle d'aujourd'hui.
  const shortDate = (date: string) => dateLabel(date, date.slice(0, 4) === today.slice(0, 4)
    ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });

  function switchView() {
    viewMode = toggleView(viewMode);
    saveViewMode(viewMode);
  }

  function suggestCategory() {
    const suggested = refusedName ? '' : suggestedCategoryId(detectProvider(draftName), categories);
    categoryValue = categoryAfterSuggestion(categoryValue, categoryChosen, suggested);
  }

  function onName(event: Event) {
    draftName = (event.currentTarget as HTMLInputElement).value;
    refusedName = !!selected && isRefused(refusals, selected.id, draftName);
    suggestCategory();
  }

  // Icône personnalisée (#52) : rien n'est envoyé avant l'enregistrement du formulaire.
  let iconFile = $state<File | null>(null);
  let iconRemoved = $state(false);
  let iconInput = $state<HTMLInputElement>();
  let iconButton = $state<HTMLButtonElement>();
  let savedVersion = $derived(iconRemoved ? null : selected?.iconVersion ?? null);
  // Icône choisie dans la bibliothèque (#81), appliquée à l'enregistrement comme un fichier.
  let libraryName = $state<string | null>(null);
  let hasIcon = $derived(!!iconFile || !!libraryName || !!savedVersion);

  function onIcon(event: Event) {
    iconFile = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (iconFile) { iconRemoved = false; libraryName = null; }
    fieldErrors = new Map();
    error = '';
  }

  function pickLibrary(name: string) {
    libraryName = name;
    iconFile = null;
    iconRemoved = false;
    if (iconInput) iconInput.value = '';
  }

  function removeIcon() {
    if (iconInput) iconInput.value = '';
    if (iconFile) iconFile = null;
    else if (libraryName) libraryName = null;
    else iconRemoved = true;
    iconButton?.focus();
  }

  /** Applique le choix d'icône ; un échec n'annule pas l'abonnement déjà enregistré. */
  async function saveIcon(id: string, had: boolean) {
    try {
      if (libraryName) await api.setIconFromLibrary(id, libraryName);
      else if (iconFile) await api.setIcon(id, iconFile, iconType(iconFile));
      else if (had && iconRemoved) await api.deleteIcon(id);
      return '';
    } catch (cause) {
      return ` ${t('sub.iconFailed', { reason: apiMessage(cause, t('sub.iconFailedReason')) })}`;
    }
  }

  function setRefused(refused: boolean) {
    refusedName = refused;
    suggestCategory();
  }

  function billingField(field: string, fallback = field) {
    const path = mode === 'create' ? `billing.${field}` : field;
    return fieldErrors.has(path) ? path : fallback;
  }

  // Ajout d'une catégorie ou d'un moyen de paiement depuis le formulaire (#49).
  async function createReference(kind: 'categories' | 'payment-methods', name: string) {
    try {
      const reference = await api.addReference(kind, name);
      if (kind === 'categories') categories = [...categories, reference];
      else paymentMethods = [...paymentMethods, reference];
      return { value: reference.id, label: reference.name };
    } catch (cause) {
      throw new Error(apiMessage(cause, t('chips.addFailed')), { cause });
    }
  }

  async function loadReferences() {
    referencesError = '';
    try {
      [categories, paymentMethods] = await Promise.all([api.references('categories'), api.references('payment-methods')]);
      referencesReady = true;
      suggestCategory();
    } catch (cause) {
      referencesError = apiMessage(cause, t('sub.referencesFailed'));
    }
  }

  async function loadCurrencies() {
    try {
      currencies = await api.currencies();
    } catch {
      currencies = null;
    }
  }

  onMount(() => { void loadReferences(); void loadCurrencies(); viewMode = readViewMode(); });

  async function openForm(
    from: HTMLButtonElement, nextMode: FormMode, commitment: Commitment | null = null, revision: Revision | null = null,
  ) {
    opener = from;
    error = '';
    fieldErrors = new Map();
    feedback = '';
    correction = revision;
    changeSchedule = !!revision?.schedule;
    selected = commitment;
    mode = nextMode;
    draftName = commitment?.name ?? '';
    categoryValue = commitment?.categoryId ?? '';
    currencyValue = commitment?.currency ?? currency;
    categoryChosen = nextMode !== 'create';
    refusedName = !!commitment && isRefused(refusals, commitment.id, commitment.name);
    iconFile = null;
    iconRemoved = false;
    libraryName = null;
    await tick();
    form?.querySelector('input')?.focus();
  }

  async function restoreFocus() {
    await tick();
    if (opener?.isConnected) opener.focus();
    else addButton?.focus();
  }

  async function closeForm() {
    mode = null;
    selected = null;
    error = '';
    fieldErrors = new Map();
    if (!busy) await restoreFocus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !mode) return;
    error = '';
    fieldErrors = new Map();
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    const text = (key: string) => String(fields.get(key) ?? '').trim();
    const name = text('name');
    if ((mode === 'create' || mode === 'edit') && !name) {
      error = t('sub.nameRequired');
      form?.querySelector<HTMLInputElement>('input[name=name]')?.focus();
      return;
    }

    const entry = {
      name, endDate: text('endDate') || null,
      ...(referencesReady ? { categoryId: text('categoryId') || null, paymentMethodId: text('paymentMethodId') || null } : {}),
      ...(proEnabled ? { professional: fields.get('professional') === 'on' } : {}),
    };

    busy = true;
    try {
      if (mode === 'edit' && selected) {
        await api.updateCommitment(selected.id, entry);
        refusals = saveRefusal(selected.id, name, refusedName);
        feedback = t('sub.edited') + await saveIcon(selected.id, !!selected.iconVersion);
      } else {
        const amountCents = parseCents(text('price'));
        if (amountCents === null) {
          error = t('sub.invalidPrice');
          return;
        }

        const schedule: Schedule = {
          cycleUnit: text('cycleUnit') as Schedule['cycleUnit'],
          cycleInterval: Number(text('cycleInterval')),
          anchorDate: text('anchorDate'),
        };
        if ((mode === 'revision' || mode === 'correction') && selected) {
          const input = {
            effectiveFrom: text('effectiveFrom'),
            amountCents,
            ...(changeSchedule ? { schedule } : {}),
          };
          if (correction) {
            await api.replaceRevision(selected.id, correction.id, input);
            feedback = t('sub.revisionCorrected');
          } else {
            await api.addRevision(selected.id, input);
            feedback = t('sub.revisionSaved');
          }
        } else {
          const added = await api.addCommitment({
            ...entry,
            ...(currencyValue && currencyValue !== currency ? { currency: currencyValue } : {}),
            billing: { amountCents, schedule },
          });
          if (refusedName) refusals = saveRefusal(added.id, name, true);
          feedback = t('sub.added') + await saveIcon(added.id, false);
        }
      }

      await closeForm();
      await onSaved();
    } catch (cause) {
      fieldErrors = getFieldErrors(cause);
      error = apiMessage(cause, t('sub.saveFailed'));
    } finally {
      busy = false;
      if (!mode) await restoreFocus();
    }
  }
</script>

<section class="subscriptions" aria-labelledby="subscriptions-title">
  <div class="section-heading">
    <h2 id="subscriptions-title">{t('sub.title')}</h2>
    <div class="heading-actions">
      <!-- Bascule liste / grille (#95) : icône seule, libellé lu par les lecteurs d'écran. -->
      <button type="button" class="secondary compact icon-toggle"
        aria-label={viewMode === 'list' ? t('sub.view.grid') : t('sub.view.list')}
        title={viewMode === 'list' ? t('sub.view.grid') : t('sub.view.list')}
        onclick={switchView}>
        {#if viewMode === 'list'}
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <rect x="3.5" y="3.5" width="7" height="7" rx="1" /><rect x="13.5" y="3.5" width="7" height="7" rx="1" />
            <rect x="3.5" y="13.5" width="7" height="7" rx="1" /><rect x="13.5" y="13.5" width="7" height="7" rx="1" />
          </svg>
        {:else}
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path d="M8.5 6h12M8.5 12h12M8.5 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
          </svg>
        {/if}
      </button>
      <button type="button" bind:this={addButton} aria-expanded={mode === 'create'}
        disabled={busy} onclick={(event) => openForm(event.currentTarget, 'create')}>{t('sub.add')}</button>
    </div>
  </div>
  {#if referencesError}
    <p class="error" role="alert">{referencesError}</p>
    <button type="button" class="secondary" onclick={loadReferences}>{t('app.retry')}</button>
  {/if}
  {#if mode}
    {#key `${mode}:${selected?.id ?? ''}:${correction?.id ?? ''}`}
      <form class="subscription-form stack" onsubmit={save} bind:this={form}>
        <h3>
          {mode === 'create' ? t('sub.form.create') : mode === 'edit'
            ? t('sub.form.edit') : mode === 'correction' ? t('sub.form.correction') : t('sub.form.revision')}
        </h3>
        {#if selected}<p>{selected.name}</p>{/if}
        <fieldset disabled={busy} class="stack">
          {#if mode === 'create' || mode === 'edit'}
            <label>
              {t('sub.name')}
              <input name="name" value={selected?.name ?? ''} maxlength="100" required oninput={onName} {...fieldAttributes(fieldErrors, 'name', 'commitment')} />
              <FieldFeedback errors={fieldErrors} field="name" prefix="commitment" />
            </label>
            <div class="provider-hint" aria-live="polite">
              {#if match || hasIcon}
                <CommitmentMark {api} name={draftName} id={selected?.id} version={savedVersion} file={iconFile} refused={refusedName} />
                {#if !match}
                  <span>{t('sub.customIcon')}</span>
                {:else if refusedName}
                  <span>{t('sub.suggestionIgnored', { provider: match.provider.name })}</span>
                  <button type="button" class="text-button" onclick={() => setRefused(false)}>{t('sub.restore')}</button>
                {:else}
                  <span>{t('sub.recognised')} <strong>{match.provider.name}</strong>
                    {#if mode === 'create' && !categoryChosen && categoryValue}
                      {t('sub.categorySuggested', { category: categories.find(({ id }) => id === categoryValue)?.name ?? '' })}
                    {/if}
                  </span>
                  <button type="button" class="text-button" onclick={() => setRefused(true)}>{t('sub.ignore')}</button>
                {/if}
              {/if}
            </div>
            <!-- Champ fichier masqué : un vrai bouton l'ouvre, avec un libellé lisible et le nom du fichier choisi. -->
            <div class="icon-field" role="group" aria-labelledby="icon-label">
              <span id="icon-label" class="field-label">{t('sub.icon')}</span>
              <div class="icon-picker">
                {#if !demo}
                  <input class="visually-hidden" type="file" accept={ICON_ACCEPT} tabindex="-1" aria-hidden="true"
                    bind:this={iconInput} onchange={onIcon} />
                  <button type="button" class="secondary compact" bind:this={iconButton} aria-describedby="icon-help"
                    onclick={() => iconInput?.click()}>
                    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>
                    {hasIcon ? t('sub.iconChange') : t('sub.iconChoose')}
                  </button>
                {/if}
                {#if iconLibrary}<IconLibrary {api} onPick={pickLibrary} />{/if}
                {#if iconFile}<span class="icon-file">{iconFile.name}</span>{/if}
                {#if libraryName}<span class="icon-file">{t('icons.chosen', { name: libraryName.replaceAll('-', ' ') })}</span>{/if}
                {#if hasIcon}
                  <button type="button" class="text-button" onclick={removeIcon}>{t('sub.iconRemove')}</button>
                {/if}
              </div>
              <small id="icon-help">{demo ? t('icons.demoHelp') : t('sub.iconFormats')}</small>
            </div>
          {/if}
          {#if mode !== 'edit'}
            <label class="price-field">
              {t('sub.price')}
              <span class="price-input">
                <input name="price" inputmode="decimal" autocomplete="off" placeholder={t('money.placeholder')}
                  value={inputMoney(correction?.amountCents ?? selected?.nextOccurrence?.amountCents ?? null)} required {...fieldAttributes(fieldErrors, billingField('amountCents'), 'commitment')} />
                <CurrencySelect bind:value={currencyValue} {currencies} fixed={mode !== 'create'} />
              </span>
              <FieldFeedback errors={fieldErrors} field={billingField('amountCents')} prefix="commitment" />
              <FieldFeedback errors={fieldErrors} field="currency" prefix="commitment" />
            </label>
          {/if}
          {#if mode === 'revision' || mode === 'correction'}
            <label>
              {t('sub.changeDate')}
              <input name="effectiveFrom" type="date" value={correction?.effectiveFrom ?? today} required {...fieldAttributes(fieldErrors, 'effectiveFrom', 'commitment')} />
              <FieldFeedback errors={fieldErrors} field="effectiveFrom" prefix="commitment" />
            </label>
            <label class="check-field">
              <input type="checkbox" bind:checked={changeSchedule} disabled={firstRevision}
                {...fieldAttributes(fieldErrors, 'schedule', 'commitment')} />
              {mode === 'correction' ? t('sub.correctionSchedule') : t('sub.alsoSchedule')}
              <FieldFeedback errors={fieldErrors} field="schedule" prefix="commitment" />
            </label>
          {/if}
          {#if mode === 'create' || ((mode === 'revision' || mode === 'correction') && changeSchedule)}
            <PeriodPicker prefix="commitment" unit={correction?.schedule?.cycleUnit ?? selected?.schedule.cycleUnit ?? 'month'}
              interval={correction?.schedule?.cycleInterval ?? selected?.schedule.cycleInterval ?? 1}
              invalid={fieldErrors.has(billingField('schedule.cycleInterval')) || fieldErrors.has(billingField('schedule.cycleUnit'))} />
            <FieldFeedback errors={fieldErrors} field={billingField('schedule.cycleInterval')} prefix="commitment" />
            <FieldFeedback errors={fieldErrors} field={billingField('schedule.cycleUnit')} prefix="commitment" />
            <label>
              {t('sub.firstCharge')}
              <input name="anchorDate" type="date" value={correction?.schedule?.anchorDate ?? today} required {...fieldAttributes(fieldErrors, billingField('schedule.anchorDate', 'anchorDate'), 'commitment')} />
              <FieldFeedback errors={fieldErrors} field={billingField('schedule.anchorDate', 'anchorDate')} prefix="commitment" />
            </label>
          {/if}
          {#if referencesReady && (mode === 'create' || mode === 'edit')}
            <div class="form-group">
              <ReferenceSelect name="categoryId" legend={t('sub.category')} noneLabel={t('sub.categoryNone')} bind:value={categoryValue}
                onPick={() => { categoryChosen = true; }}
                options={categories.map((c) => ({ value: c.id, label: c.name }))}
                invalid={fieldErrors.has('categoryId')} describedBy={fieldErrors.has('categoryId') ? 'commitment-categoryId-error' : undefined}
                onCreate={(name) => createReference('categories', name)} />
              <FieldFeedback errors={fieldErrors} field="categoryId" prefix="commitment" />
              <!-- Moyen de paiement : même liste déroulante que la catégorie (#92, validé le 30/11). -->
              <ReferenceSelect name="paymentMethodId" legend={t('sub.paymentMethod')} noneLabel={t('sub.paymentNone')} addLabel={t('chips.addMasculine')} value={selected?.paymentMethodId ?? ''}
                options={paymentMethods.map((m) => ({ value: m.id, label: m.name }))}
                invalid={fieldErrors.has('paymentMethodId')} describedBy={fieldErrors.has('paymentMethodId') ? 'commitment-paymentMethodId-error' : undefined}
                onCreate={(name) => createReference('payment-methods', name)} />
              <FieldFeedback errors={fieldErrors} field="paymentMethodId" prefix="commitment" />
            </div>
          {/if}
          {#if mode === 'create' || mode === 'edit'}
            <label>
              {t('sub.endDate')}
              <input name="endDate" type="date" value={selected?.endDate ?? ''} {...fieldAttributes(fieldErrors, 'endDate', 'commitment')} />
              <FieldFeedback errors={fieldErrors} field="endDate" prefix="commitment" />
            </label>
            {#if proEnabled}
              <!-- Pro/perso (#105) : seulement si le foyer a activé l'option ; perso par défaut. -->
              <label class="check-field pro-field">
                <input type="checkbox" name="professional" checked={selected?.professional ?? false} />
                <span class="pro-badge" aria-hidden="true">{t('pro.badge')}</span> {t('pro.commitmentField')}
              </label>
            {/if}
          {/if}
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <div class="actions">
            <button type="submit">{busy ? t('common.saving') : (mode === 'revision' || mode === 'correction')
              ? t('sub.saveChange') : t('sub.save')}</button>
            <button type="button" class="secondary" onclick={closeForm}>{t('common.cancel')}</button>
          </div>
        </fieldset>
      </form>
    {/key}
  {/if}
  <div role="status">{feedback}</div>
  {#if commitments.length === 0}
    <p class="empty-state">{t('sub.empty')}</p>
  {:else if shown.length === 0}
    <p class="empty-state">{t('scope.emptyCommitments')}</p>
  {:else}
    <!-- Revue UX du 09/12 : tri selon la langue, deux lignes par abonnement (nom et catégorie, puis
         prochain prélèvement), moyen de paiement dans le détail, terminés rangés à part. -->
    {#if groups.current.length}
      <ul class="entry-list commitment-rows" class:grid={viewMode === 'grid'}>
        {#each groups.current as commitment (commitment.id)}{@render row(commitment)}{/each}
      </ul>
    {/if}
    {#if groups.ended.length}
      <h3 class="ended-title">{t('sub.endedTitle')} <span class="count">{groups.ended.length}</span></h3>
      <ul class="entry-list commitment-rows ended-rows" class:grid={viewMode === 'grid'}>
        {#each groups.ended as commitment (commitment.id)}{@render row(commitment)}{/each}
      </ul>
    {/if}
  {/if}
</section>

{#snippet row(commitment: Commitment)}
  {@const category = categories.find(({ id }) => id === commitment.categoryId)}
  {@const method = paymentMethods.find(({ id }) => id === commitment.paymentMethodId)}
  {@const amount = shownAmount(commitment)}
  <li class:pro={proEnabled && commitment.professional} class:ended={commitment.status === 'ended'}>
    <div class="entry-name with-mark">
      <CommitmentMark {api} name={commitment.name} id={commitment.id} version={commitment.iconVersion}
        tone={categoryTone(commitment.categoryId)} refused={isRefused(refusals, commitment.id, commitment.name)} />
      <h3>{commitment.name}{#if proEnabled && commitment.professional} <span class="pro-badge">{t('pro.badge')}</span>{/if}
        {#if category}<span class="category-pill">{category.name}</span>{/if}</h3>
      <p>
        {#if commitment.status === 'ended'}
          {commitment.endDate ? t('sub.endedOn', { date: dateLabel(commitment.endDate) }) : t('sub.ended')}
        {:else if commitment.nextOccurrence}
          {t('sub.nextShort', { date: shortDate(commitment.nextOccurrence.date) })}
        {:else}
          {t('sub.noUpcoming')}
        {/if}
        {#if commitment.status === 'active' && commitment.endDate}
          · {t('sub.endsOn', { date: dateLabel(commitment.endDate) }).toLowerCase()}
        {/if}
      </p>
    </div>
    <div class="entry-cost">
      {#if amount !== null}
        <strong>{formatMoney(amount, commitment.currency)}</strong>
      {/if}
      <p>{commitment.status === 'ended' ? t('sub.lastPrice') : scheduleLabel(commitment.schedule)}</p>
    </div>
    <div class="entry-actions">
      <RowMenu label={t('sub.actionsFor', { name: commitment.name })} disabled={busy}
        items={rowItems(commitment)} onSelect={(action, from) => onRowAction(commitment, action, from)} />
    </div>
    {#if removingEntry?.id === commitment.id}
      <div class="entry-remove" role="group" aria-labelledby={`remove-${commitment.id}`}>
        <p id={`remove-${commitment.id}`} tabindex="-1">{t('sub.deleteEntryConfirm', { name: commitment.name })}</p>
        {#if removeEntryError}<p class="error" role="alert">{removeEntryError}</p>{/if}
        <div class="actions">
          <button type="button" class="danger" disabled={busy} onclick={removeEntry}>{t('common.confirmDelete')}</button>
          <button type="button" class="secondary" disabled={busy} onclick={cancelRemoveEntry}>{t('common.cancel')}</button>
        </div>
      </div>
    {/if}
    {#if historyOpen.includes(commitment.id)}
      <dl class="entry-details">
        <div><dt>{t('sub.paymentMethod')}</dt><dd>{method?.name ?? t('sub.paymentNone')}</dd></div>
        <div><dt>{t('sub.frequency')}</dt><dd>{scheduleLabel(commitment.schedule)}</dd></div>
        {#if commitment.endDate}<div><dt>{t('sub.endLabel')}</dt><dd>{dateLabel(commitment.endDate)}</dd></div>{/if}
      </dl>
      <CommitmentHistory {api} {commitment} {admin} disabled={busy}
        onCorrect={(from, revision) => openForm(from, 'correction', commitment, revision)}
        onDeleted={async () => { feedback = t('sub.revisionDeleted'); await onSaved(); }} />
    {/if}
  </li>
{/snippet}
