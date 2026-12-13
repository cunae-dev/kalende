<script lang="ts">
  // Langue de l'interface (#83) : gardée sur l'appareil et enregistrée sur le compte (mails, listes
  // préremplies). La page se recharge pour afficher tous les textes dans la nouvelle langue.
  import { apiMessage, type KalendeApi, type User } from './api';
  import { locale, localeNames, locales, setLocale, t, type Locale } from './i18n';

  // Sans api (avant la connexion, #97) : la langue n'est gardée que sur l'appareil.
  let { api, onAccountChanged, reload = () => location.reload(), name = 'settings-locale' }: {
    api?: KalendeApi;
    onAccountChanged?: (user: User) => void;
    reload?: () => void;
    name?: string;
  } = $props();

  let busy = $state(false);
  let error = $state('');
  const current = locale();

  async function choose(next: Locale) {
    if (busy || next === current) return;
    busy = true;
    error = '';
    setLocale(next);
    if (!api) {
      reload();
      return;
    }
    try {
      onAccountChanged?.(await api.updateMe({ locale: next }));
      reload();
    } catch (cause) {
      // Choix gardé sur l'appareil ; le compte (et donc les mails) garde l'ancienne langue.
      error = apiMessage(cause, t('lang.saveFailed', {}, next));
      busy = false;
    }
  }
</script>

<fieldset class="theme-choice" disabled={busy}>
  <legend>{t('lang.legend')}</legend>
  {#each locales as value (value)}
    <label class="check-field" lang={value}>
      <input type="radio" {name} {value} checked={current === value} onchange={() => choose(value)} />
      {localeNames[value]}
    </label>
  {/each}
</fieldset>
<small>{api ? t('lang.help') : t('lang.helpDevice')}</small>
{#if error}<p class="error" role="alert">{error}</p>{/if}
