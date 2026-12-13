// Lectures des revenus par l'écran Revenus, partagées avec l'accueil (#137).
import type { Income, KalendeApi } from './api.ts';

/**
 * Chaque appel lance une seule lecture. Après un enregistrement, l'accueil reçoit la même ; si elle
 * échoue, il reste en retard : le réessai la lui repasse, jusqu'à une lecture réussie.
 */
export function incomeReader(client: Pick<KalendeApi, 'incomes'>, refreshHome: (reading: Promise<Income[]>) => Promise<void>) {
  let homeLate = false;
  return ({ saved }: { saved: boolean }) => {
    if (saved) homeLate = true;
    const reading = client.incomes();
    const home = homeLate ? refreshHome(reading) : Promise.resolve();
    reading.then(() => { homeLate = false; }, () => undefined);
    return { reading, home };
  };
}
