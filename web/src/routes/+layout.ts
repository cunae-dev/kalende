import { applyColor, applyTheme, readColor, readTheme } from '../lib/theme';

export const ssr = false;

// Avant le premier rendu : le thème et la couleur choisis s'applique dès le chargement de l'application.
// Le test sur document évite toute exécution pendant l'analyse du build.
if (typeof document !== 'undefined') {
  applyTheme(readTheme());
  applyColor(readColor());
}
