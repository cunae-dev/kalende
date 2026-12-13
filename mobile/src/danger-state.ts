// Règles d'état de la zone de danger (#112, #115, #118) : fail-closed tant que les membres
// ou le nom du foyer ne sont pas chargés, et détection du refus de mot de passe (422).
import { ApiError, deletionPlan, namesMatch, needsNameConfirmation, type Deletion } from './shared.ts';

/** Mauvais mot de passe : 422 invalid_password, la session reste ouverte. */
export function wrongPassword(cause: unknown): boolean {
  return cause instanceof ApiError
    && (cause.code === 'invalid_password' || cause.errors.some((issue) => issue.code === 'invalid_password'));
}

export function canPurgeHousehold(input: { householdName: string; name: string; password: string }): boolean {
  return input.password !== '' && namesMatch(input.name, input.householdName);
}

export interface DeleteSheetState {
  status: 'loading' | 'error' | 'ready';
  plan: Deletion;
  lastMember: boolean;
  needsName: boolean;
  canDelete: boolean;
}

export function deleteSheetState(input: {
  admin: boolean;
  members: number | null | undefined;
  alsoHousehold: boolean;
  householdName: string;
  name: string;
  password: string;
}): DeleteSheetState {
  if (input.members === undefined) {
    return { status: 'loading', plan: 'account', lastMember: false, needsName: false, canDelete: false };
  }
  if (input.members === null) {
    return { status: 'error', plan: 'account', lastMember: false, needsName: false, canDelete: false };
  }
  const plan = deletionPlan({ admin: input.admin, members: input.members, alsoHousehold: input.alsoHousehold });
  const lastMember = input.members <= 1;
  const needsName = needsNameConfirmation(plan);
  const canDelete = input.password !== '' && (!needsName || namesMatch(input.name, input.householdName));
  return { status: 'ready', plan, lastMember, needsName, canDelete };
}
