// Thème de l'app, aligné sur le web (web/src/app.css, #36, #46, #62) : mêmes couleurs, mêmes trois
// accents (bleu roi, indigo, océan), clair / sombre / système, police Manrope.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { readColor, readTheme, saveColor, saveTheme, type Color, type Theme } from './shared';

const accents: Record<Color, {
  brand: string; tint: string; tintBorder: string;
  dark: string; darkInk: string; darkText: string; darkTint: string; darkTintBorder: string;
}> = {
  bleu: {
    brand: '#1d4ed8', tint: '#eaf1fe', tintBorder: '#bfd3fb',
    dark: '#93c5fd', darkInk: '#0c1f3d', darkText: '#a6cffd', darkTint: '#1b2a42', darkTintBorder: '#33527e',
  },
  indigo: {
    brand: '#4338ca', tint: '#eef0fd', tintBorder: '#c7cdf7',
    dark: '#a5b4fc', darkInk: '#1e1b4b', darkText: '#b4c0fd', darkTint: '#26284a', darkTintBorder: '#424685',
  },
  ocean: {
    brand: '#075985', tint: '#e8f4fb', tintBorder: '#b5d9ee',
    dark: '#7dd3fc', darkInk: '#082f49', darkText: '#8fdafd', darkTint: '#16303c', darkTintBorder: '#2a5a70',
  },
};

export interface Palette {
  dark: boolean;
  bg: string;
  text: string;
  surface: string;
  border: string;
  controlBorder: string;
  muted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  tint: string;
  tintBorder: string;
  error: string;
  alertText: string;
  alertBg: string;
  alertBorder: string;
  chartIncome: string;
  /** Pro/perso (#105) : prune, comme le web. */
  pro: string;
  proTint: string;
}

export function palette(dark: boolean, color: Color): Palette {
  const a = accents[color];
  return dark
    ? {
      dark, bg: '#17181b', text: '#e6e7ea', surface: '#212226', border: '#35373d', controlBorder: '#6e727c',
      muted: '#a9adb6', primary: a.dark, onPrimary: a.darkInk, accent: a.darkText, tint: a.darkTint,
      tintBorder: a.darkTintBorder, error: '#ff9c90', alertText: '#ffd7ad', alertBg: '#3a2715',
      alertBorder: '#f2a865', chartIncome: '#5eead4', pro: '#f0abfc', proTint: '#3a2140',
    }
    : {
      dark, bg: '#f5f6f8', text: '#1c2130', surface: '#ffffff', border: '#dde1e8', controlBorder: '#7c8494',
      muted: '#4a5263', primary: a.brand, onPrimary: '#ffffff', accent: a.brand, tint: a.tint,
      tintBorder: a.tintBorder, error: '#b42318', alertText: '#78250c', alertBg: '#fff1da',
      alertBorder: '#a45013', chartIncome: '#0f766e', pro: '#a21caf', proTint: '#fbeafd',
    };
}

/** Familles Manrope embarquées (assets/fonts), une par graisse : Android ne lit pas la police variable. */
export const font = {
  light: 'Manrope-300',
  regular: 'Manrope-400',
  medium: 'Manrope-500',
  semibold: 'Manrope-600',
  bold: 'Manrope-700',
} as const;

interface ThemeState {
  colors: Palette;
  theme: Theme;
  color: Color;
  setTheme: (theme: Theme) => void;
  setColor: (color: Color) => void;
}

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [theme, setThemeState] = useState<Theme>(() => readTheme());
  const [color, setColorState] = useState<Color>(() => readColor());
  const dark = theme === 'dark' || (theme === 'system' && system === 'dark');

  const value = useMemo<ThemeState>(() => ({
    colors: palette(dark, color),
    theme,
    color,
    setTheme(next) { saveTheme(next); setThemeState(next); },
    setColor(next) { saveColor(next); setColorState(next); },
  }), [dark, color, theme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const state = useContext(ThemeContext);
  if (!state) throw new Error('useTheme hors de ThemeProvider');
  return state;
}
