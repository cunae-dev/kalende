// Navigation de l'application (#47) : une section par adresse (#accueil, #revenus…),
// pour que le bouton retour et les liens partagés fonctionnent sans routeur.
export const sections = [
  { id: 'accueil', label: 'nav.accueil' },
  { id: 'revenus', label: 'nav.revenus' },
  { id: 'calendrier', label: 'nav.calendrier' },
  { id: 'bilan', label: 'nav.bilan' },
  { id: 'parametres', label: 'nav.parametres' },
] as const; // label : clé de traduction (i18n/messages/fr.json)

export type Section = typeof sections[number]['id'];

/**
 * Parties de l'adresse, en minuscules : « #parametres/compte » → ['parametres', 'compte'].
 * Un % mal formé (#137) ne doit pas faire planter l'app : l'adresse est alors gardée telle quelle,
 * donc inconnue, et mène à l'accueil.
 */
function hashParts(hash: string): string[] {
  const raw = hash.replace(/^#\/?/, '');
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch {
    // Adresse mal encodée : lue sans décodage.
  }
  return text.toLowerCase().split('/');
}

/**
 * Vrai si le fragment ne peut pas être décodé (« #% », « #%E0 »). SvelteKit le décode sans
 * protection au premier affichage (recherche de l'ancre à faire défiler) et laisse une URIError en
 * console (#138) : hooks.client.ts le retire avant le démarrage du routeur.
 */
export function malformedHash(hash: string): boolean {
  try {
    decodeURIComponent(hash.replace(/^#/, ''));
    return false;
  } catch {
    return true;
  }
}

/** Lit la section dans l'adresse ; une adresse inconnue ou vide mène à l'accueil. */
export function sectionFromHash(hash: string): Section {
  // « #parametres/foyer » : la partie après la barre choisit l'onglet des Paramètres.
  const id = hashParts(hash)[0];
  // Ancienne section « Comptes » : elle vit désormais dans Paramètres.
  if (id === 'comptes' || id === 'membres') return 'parametres';
  return sections.find((section) => section.id === id)?.id ?? 'accueil';
}

/**
 * Revient à l'accueil à la fin d'une session : l'adresse suit la section. Sans cela, un clic sur
 * la section restée dans l'adresse ne déclenche aucun `hashchange` après reconnexion.
 * `replace` n'ajoute pas d'entrée à l'historique.
 */
export function returnHome(address: { readonly hash: string; replace(url: string): void }): Section {
  if (address.hash && address.hash !== '#accueil') address.replace('#accueil');
  return 'accueil';
}

// Onglets des Paramètres (décision du 30/11) : #parametres/apparence, /compte, /notifications,
// /administration. Les anciennes adresses /foyer et /donnees mènent à Administration, qui regroupe
// membres et export. Un onglet inconnu mène au premier.
export const settingsTabs = ['apparence', 'compte', 'notifications', 'administration'] as const;
export type SettingsTab = typeof settingsTabs[number];

const legacyTabs: Record<string, SettingsTab> = { foyer: 'administration', donnees: 'administration' };

export function settingsTabFromHash(hash: string, available: readonly SettingsTab[] = settingsTabs): SettingsTab {
  const [section, raw = ''] = hashParts(hash);
  const fallback = available[0] ?? 'apparence';
  if (section !== 'parametres') return fallback;
  const tab = legacyTabs[raw] ?? raw;
  return available.find((id) => id === tab) ?? fallback;
}
