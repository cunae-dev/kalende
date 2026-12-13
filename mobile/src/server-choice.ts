// Choix du serveur au premier lancement ou au changement de serveur (#96) :
// app.kalende.fr par défaut, ou adresse HTTPS saisie si « serveur auto-hébergé » est coché.
import { defaultServer, normalizeServer } from './shared.ts';

export interface ServerChoiceState {
  selfHosted: boolean;
  customAddress: string;
}

export function initialServerChoice(savedServer: string): ServerChoiceState {
  const normalized = normalizeServer(savedServer);
  if (normalized && normalized !== defaultServer) {
    return { selfHosted: true, customAddress: normalized };
  }
  return { selfHosted: false, customAddress: '' };
}

export function resolveServerChoice(selfHosted: boolean, customAddress: string): string | null {
  return selfHosted ? normalizeServer(customAddress) : defaultServer;
}
