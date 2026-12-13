// Icônes du menu, reprises telles quelles du web (AppNav.svelte), en trait.
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type Section = 'accueil' | 'revenus' | 'calendrier' | 'bilan' | 'parametres';

const paths: Record<Section, string> = {
  accueil: 'M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z',
  revenus: 'M4 7h16v10H4zM4 10h16M8 14h3',
  calendrier: 'M5 6h14v14H5zM5 10h14M9 4v4M15 4v4',
  bilan: 'M4 20h16M7 17v-6M12 17V7M17 17v-9',
  parametres: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8',
};

export function NavIcon({ section, color, size = 22 }: { section: Section; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round">
      <Path d={paths[section]} />
    </Svg>
  );
}

export function GridIcon({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8}>
      <Rect x={3.5} y={3.5} width={7} height={7} rx={1} /><Rect x={13.5} y={3.5} width={7} height={7} rx={1} />
      <Rect x={3.5} y={13.5} width={7} height={7} rx={1} /><Rect x={13.5} y={13.5} width={7} height={7} rx={1} />
    </Svg>
  );
}

export function ListIcon({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
      <Path d="M8.5 6h12M8.5 12h12M8.5 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </Svg>
  );
}

export function HelpIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M9.6 9.4a2.5 2.5 0 0 1 4.85.85c0 1.7-2.45 2.2-2.45 3.6" />
      <Circle cx={12} cy={16.9} r={0.95} fill={color} stroke="none" />
    </Svg>
  );
}
