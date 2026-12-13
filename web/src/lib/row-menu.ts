// Menu « ⋯ » d'une ligne (#109) : touches du motif « menu bouton » de l'ARIA APG.
// Flèches pour parcourir (en boucle), Début/Fin, Échap ferme et rend le focus au bouton,
// Tab ferme et laisse le focus suivre son cours.
export type MenuMove = { focus: number } | { close: 'restore' | 'leave' } | null;

export function menuKey(key: string, index: number, count: number): MenuMove {
  if (count <= 0) return key === 'Escape' ? { close: 'restore' } : null;
  switch (key) {
    case 'ArrowDown': return { focus: (index + 1) % count };
    case 'ArrowUp': return { focus: index < 0 ? count - 1 : (index - 1 + count) % count };
    case 'Home': return { focus: 0 };
    case 'End': return { focus: count - 1 };
    case 'Escape': return { close: 'restore' };
    case 'Tab': return { close: 'leave' };
    default: return null;
  }
}

/** Touches du bouton fermé : flèche bas ouvre sur le premier choix, flèche haut sur le dernier. */
export function openerKey(key: string, count: number): number | null {
  if (count <= 0) return null;
  if (key === 'ArrowDown') return 0;
  if (key === 'ArrowUp') return count - 1;
  return null;
}
