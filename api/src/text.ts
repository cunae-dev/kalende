// Petites vérifications de texte sans expression régulière à retour arrière (ReDoS, #53).

/** Retire les barres obliques finales. */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

/** Adresse plausible : un seul @, partie locale non vide, domaine avec un point intérieur, aucun espace. */
export function isPlausibleEmail(value: string): boolean {
  if (value.length > 254 || /\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  return dot > 0 && dot < domain.length - 1 && !domain.startsWith('.');
}
