// Thème de l'interface (#36, #62). Gardé dans ce navigateur : il suit l'appareil, pas le compte.
import { browserStorage } from './storage.ts';
export const themes = ['system', 'light', 'dark'] as const;
export type Theme = typeof themes[number];

const key = 'kalende.theme';

type ThemeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readTheme(storage: ThemeStorage | null = browserStorage()): Theme {
  try {
    const value = storage?.getItem(key);
    return themes.includes(value as Theme) ? value as Theme : 'system';
  } catch {
    return 'system';
  }
}

/** « Système » retire l'attribut : la feuille de style suit alors prefers-color-scheme. */
export function applyTheme(theme: Theme, root: Pick<HTMLElement, 'dataset'> = document.documentElement) {
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
}

export function saveTheme(theme: Theme, storage: ThemeStorage | null = browserStorage()) {
  try {
    if (theme === 'system') storage?.removeItem(key);
    else storage?.setItem(key, theme);
  } catch {
    // Stockage bloqué : le thème s'applique quand même jusqu'à la fermeture de la page.
  }
}

/** Couleurs d'accent (#62). La première est celle par défaut ; les valeurs sont dans app.css. */
export const colors = ['bleu', 'indigo', 'ocean'] as const;
export type Color = typeof colors[number];

const colorKey = 'kalende.color';

export function readColor(storage: ThemeStorage | null = browserStorage()): Color {
  try {
    const value = storage?.getItem(colorKey);
    return colors.includes(value as Color) ? value as Color : colors[0];
  } catch {
    return colors[0];
  }
}

export function applyColor(color: Color, root: Pick<HTMLElement, 'dataset'> = document.documentElement) {
  if (color === colors[0]) delete root.dataset.color;
  else root.dataset.color = color;
}

export function saveColor(color: Color, storage: ThemeStorage | null = browserStorage()) {
  try {
    if (color === colors[0]) storage?.removeItem(colorKey);
    else storage?.setItem(colorKey, color);
  } catch {
    // Stockage bloqué : la couleur s'applique quand même jusqu'à la fermeture de la page.
  }
}
