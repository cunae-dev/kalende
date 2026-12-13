// Documentation de Kalende (doc.kalende.fr, #98). Site statique : aucune ressource extérieure,
// aucun service tiers (ni recherche hébergée, ni statistiques, ni polices distantes).
// Les adresses de la doc 0.5 (installation.html, modes.html…) restent valables : trailingSlash false
// écrit installation.html. Liens et ancres cassés font échouer la construction.
import type { Config } from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

// Doc bilingue (#130) : le français reste la langue par défaut, l'anglais est servi sous /en/.
// Une page absente de i18n/en retombe sur la page française. Titre et description suivent la langue
// construite ; navbar et pied de page sont traduits dans i18n/en/docusaurus-theme-classic.
const english = process.env.DOCUSAURUS_CURRENT_LOCALE === 'en';

const config: Config = {
  title: english ? 'Kalende documentation' : 'Documentation Kalende',
  tagline: english ? 'Subscriptions, recurring expenses and income' : 'Abonnements, dépenses récurrentes et revenus',
  url: 'https://doc.kalende.fr',
  baseUrl: '/',
  trailingSlash: false,
  // Bandeau d'erreur de baseUrl : il contient un lien vers docusaurus.io.
  baseUrlIssueBanner: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  onDuplicateRoutes: 'throw',
  markdown: { format: 'detect', hooks: { onBrokenMarkdownLinks: 'throw' } },
  i18n: {
    defaultLocale: 'fr',
    locales: ['fr', 'en'],
    localeConfigs: { fr: { label: 'Français', htmlLang: 'fr' }, en: { label: 'English', htmlLang: 'en' } },
  },
  noIndex: false,
  presets: [
    [
      'classic',
      {
        docs: { routeBasePath: '/', sidebarPath: './sidebars.ts', editUrl: undefined },
        blog: false,
        pages: false,
        sitemap: false,
        theme: { customCss: './src/css/custom.css' },
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    // Favicon « K noir avec un point » (#99), le même que l’app et kalende.fr.
    favicon: 'favicon.ico',
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: 'Kalende',
      items: [
        { to: '/', label: 'Utiliser', position: 'left', activeBaseRegex: '^/(en/?)?((premiers-pas|abonnements|revenus|mois-et-calendrier|bilan|parametres|jetons)(\\.html)?)?$' },
        { to: '/auto-hebergement', label: 'Auto-hébergement', position: 'left' },
        { to: '/api', label: 'API', position: 'left' },
        { type: 'localeDropdown', position: 'right' },
      ],
    },
    footer: {
      style: 'light',
      copyright: 'Kalende est un logiciel libre sous licence AGPL-3.0-only.',
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
