// Administration (#112), décisions du 30/11 :
// - purge = vider les données financières du foyer (abonnements, revenus, historique, icônes, listes),
//   en gardant le foyer, ses réglages et ses comptes ;
// - supprimer mon compte ; si c'est le dernier membre, le foyer part avec lui ;
// - un administrateur choisit en plus : « Supprimer également le foyer ? ».
export type Deletion = 'account' | 'household';

export interface DeletionContext {
  admin: boolean;
  /** Comptes du foyer, le mien compris. */
  members: number;
  /** Réponse de l'admin à « Supprimer également le foyer ? ». */
  alsoHousehold: boolean;
}

/** Ce que la suppression emporte : mon compte seul, ou le foyer entier. */
export function deletionPlan({ admin, members, alsoHousehold }: DeletionContext): Deletion {
  if (members <= 1) return 'household';
  return admin && alsoHousehold ? 'household' : 'account';
}

/** Le foyer part : il faut retaper son nom, comme pour la purge. */
export function needsNameConfirmation(plan: Deletion) {
  return plan === 'household';
}

/** Nom tapé à l'identique, aux espaces de bord et à la forme Unicode près (pas à la casse près). */
export function namesMatch(typed: string, name: string) {
  const clean = (text: string) => text.normalize('NFC').trim();
  return clean(name) !== '' && clean(typed) === clean(name);
}
