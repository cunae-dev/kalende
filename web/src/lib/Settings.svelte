<script lang="ts">
  // Paramètres en onglets : Compte, Apparence, Foyer (admin), Données. Chaque onglet a son adresse
  // (#parametres/foyer) : le bouton retour et les liens partagés fonctionnent sans routeur. Les
  // réglages du foyer (membres, et plus tard moyens de paiement, séparation pro / perso) vivent
  // dans « Foyer », visible par l'admin seul.
  import { onMount, tick } from 'svelte';
  import { type KalendeApi, type Mode, type User } from './api';
  import AccountDetails from './AccountDetails.svelte';
  import Accounts from './Accounts.svelte';
  import PasswordForm from './PasswordForm.svelte';
  import ThemeChoices from './ThemeChoices.svelte';
  import { t, type MessageKey } from './i18n';
  import LanguageChoice from './LanguageChoice.svelte';
  import ExportData from './ExportData.svelte';
  import type { ExportSession } from './download-export';
  import ApiTokens from './ApiTokens.svelte';
  import DangerZone from './DangerZone.svelte';
  import HouseholdOptions from './HouseholdOptions.svelte';
  import Notifications from './Notifications.svelte';
  import { settingsTabFromHash, settingsTabs, type SettingsTab } from './navigation';
  import { sourceCodeUrl } from './source';

  let { api, user, mode, mailEnabled, onPasswordChanged, onAccountChanged, demo = false, householdName = '', onPurged = () => {}, onAccountDeleted = () => {}, proEnabled = false, onProChanged = () => {}, version = '', exportSession }: {
    api: KalendeApi;
    /** Démo (#65) : compte, mot de passe et comptes du foyer ne se modifient pas. */
    demo?: boolean;
    user: User;
    mode: Mode;
    mailEnabled: boolean;
    onPasswordChanged: () => void;
    onAccountChanged: (user: User) => void;
    /** Nom du foyer : confirmation écrite de la purge et de la suppression du foyer (#112). */
    householdName?: string;
    onPurged?: () => Promise<void> | void;
    onAccountDeleted?: (householdToo: boolean) => void;
    /** Option pro/perso du foyer (#105), réglée par l'admin. */
    proEnabled?: boolean;
    onProChanged?: () => Promise<void> | void;
    /** Version du serveur Kalende (/meta), affichée avec le lien vers le code source (AGPL, #89). */
    version?: string;
    exportSession?: () => ExportSession;
  } = $props();

  const labels: Record<SettingsTab, MessageKey> = {
    apparence: 'settings.tab.appearance',
    compte: 'settings.tab.account',
    notifications: 'settings.tab.notifications',
    administration: 'settings.tab.administration',
  };
  const hints: Record<SettingsTab, MessageKey> = {
    apparence: 'settings.hint.appearance',
    compte: 'settings.hint.account',
    notifications: 'settings.hint.notifications',
    administration: 'settings.hint.administration',
  };

  // Administration : tout le monde y exporte ses données ; membres et purge pour l'admin seul.
  const admin = $derived(user.role === 'admin' && !demo);
  const available = settingsTabs;
  let tab = $state<SettingsTab>('apparence');

  let nav = $state<HTMLElement>();

  async function follow() {
    tab = settingsTabFromHash(location.hash, available);
    // Téléphone : la rangée d'onglets défile ; l'onglet actif est ramené dans le champ de vision.
    await tick();
    nav?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  onMount(() => {
    void follow();
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  });
</script>

<div class="settings-layout">
  <nav class="settings-nav" aria-label={t('settings.navLabel')} bind:this={nav}>
    <ul>
      {#each available as id (id)}
        <li>
          <a href={`#parametres/${id}`} aria-current={tab === id ? 'page' : undefined}>
            <span class="settings-nav-label">{t(labels[id])}</span>
            <small>{t(hints[id])}</small>
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="settings-page">
    {#if tab === 'compte'}
      <section class="settings-panel" aria-labelledby="account-title">
        <h2 id="account-title">{t('settings.account')}</h2>
        <AccountDetails {api} {user} {mode} {mailEnabled} {onAccountChanged} {demo} />
      </section>
      {#if !demo}
        <section class="settings-panel" aria-labelledby="password-title">
          <h2 id="password-title">{t('login.password')}</h2>
          <p class="empty-note">{t('settings.passwordNote')}</p>
          <PasswordForm {api} labelledby="password-title" onChanged={onPasswordChanged} />
        </section>
        <ApiTokens {api} />
      {/if}
    {:else if tab === 'apparence'}
      <section class="settings-panel appearance-panel" aria-labelledby="app-settings-title">
        <h2 id="app-settings-title">{t('settings.tab.appearance')}</h2>
        <div class="appearance-group">
          <LanguageChoice {api} {onAccountChanged} />
        </div>
        <div class="appearance-group">
          <ThemeChoices prefix="settings" />
        </div>
      </section>
    {:else if tab === 'notifications'}
      <Notifications {api} admin={user.role === 'admin'} {demo} />
    {:else}
      {#if admin}
        <HouseholdOptions {api} {proEnabled} onChanged={onProChanged} />
        <Accounts {api} {mode} {mailEnabled} currentUserId={user.id} {onAccountChanged} />
      {/if}
      <ExportData {api} {exportSession} />
      {#if !demo}
        <DangerZone {api} {admin} {householdName} {onPurged} {onAccountDeleted} {exportSession} />
      {/if}
    {/if}
    <!-- Sous chaque onglet : version et code source, que la licence AGPL demande de proposer (#89). -->
    <p class="settings-about">
      {#if version}<span>{t('settings.version', { version })}</span><span aria-hidden="true">·</span>{/if}
      <span>{t('settings.license')}</span><span aria-hidden="true">·</span>
      <!-- Lien externe (constante de source.ts), hors du routeur de l'app : resolve() ne s'applique pas. -->
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
      <a href={sourceCodeUrl} target="_blank" rel="noopener">{t('settings.sourceCode')}<span class="visually-hidden"> {t('settings.newTab')}</span></a>
    </p>
  </div>
</div>
