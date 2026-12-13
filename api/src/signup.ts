/** Lit KALENDE_SIGNUP : `open` ouvre l'inscription ; vide ou `closed` la ferme (défaut). */
export function parseSignup(value: string | undefined): boolean {
  const raw = (value ?? '').trim();
  if (raw === '' || raw === 'closed') return false;
  if (raw === 'open') return true;
  throw new Error(`KALENDE_SIGNUP=${raw} refusé : indiquer open ou closed.`);
}
