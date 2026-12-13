// Extrait le jeton de réinitialisation (#108) d'un lien complet collé depuis un mail ou d'un code brut.

export function extractResetToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    const param = url.searchParams.get('token')?.trim();
    if (param) return param;
  } catch {
    // Pas une URL complète : on vérifie une requête ?token=… ou un jeton brut.
  }
  const match = /(?:^|[?&])token=([^&#\s]+)/i.exec(trimmed);
  if (match) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  return trimmed;
}
