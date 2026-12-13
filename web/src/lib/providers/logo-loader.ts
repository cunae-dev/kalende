// Logos des fournisseurs chargés à la demande (#51) : une fois la base élargie, logos.ts pèse plus
// lourd que le reste de l'accueil. Il part donc dans un morceau à part, demandé par la première
// pastille qui en a besoin. Le mobile, lui, l'importe directement (mobile/src/shared.ts).
type Logos = Record<string, string>;

let cache: Logos | null = null;
let pending: Promise<Logos> | null = null;

/** Logos déjà chargés, ou null. */
export const loadedLogos = () => cache;

/** Charge les logos une seule fois. En cas d'échec : aucun logo (initiale), nouvel essai au prochain appel. */
export function loadLogos(load: () => Promise<{ logos: Logos }> = () => import('./logos.ts')): Promise<Logos> {
  pending ??= load().then(
    (module) => (cache = module.logos),
    () => {
      pending = null;
      return {};
    },
  );
  return pending;
}
