import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

// Deux parties : utiliser l'application, puis l'héberger soi-même (#98, revue 0.9.5).
// Les fichiers restent à plat dans docs/ : les adresses (installation.html…) et la découverte
// des composants Weblate (doc/docs/<page>.md) ne changent pas.
const sidebars: SidebarsConfig = {
  doc: [
    {
      type: 'category',
      label: 'Utiliser Kalende',
      collapsible: false,
      items: ['index', 'premiers-pas', 'abonnements', 'revenus', 'mois-et-calendrier', 'bilan', 'parametres', 'jetons'],
    },
    {
      type: 'category',
      label: 'Auto-hébergement',
      collapsible: false,
      items: ['auto-hebergement', 'installation', 'modes', 'configuration', 'mails', 'sauvegarde', 'mise-a-jour', 'commandes'],
    },
    {
      type: 'category',
      label: 'Développeurs',
      collapsible: false,
      items: ['api'],
    },
  ],
};

export default sidebars;
