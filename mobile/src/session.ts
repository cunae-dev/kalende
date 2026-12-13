// Session de l'app : gardée dans le stockage sécurisé du système (Keystore Android), pour rester
// connecté après la fermeture de l'app. Le web, lui, la garde dans sessionStorage.
import * as SecureStore from 'expo-secure-store';
import type { Session } from './shared';
import { readSessionFrom, saveSessionTo } from './session-logic';

export function readSession(): Promise<Session | null> {
  return readSessionFrom(SecureStore);
}

export function saveSession(session: Session | null): Promise<void> {
  return saveSessionTo(SecureStore, session);
}
