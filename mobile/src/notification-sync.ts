// Orchestration pure et sérialisée de la synchronisation des rappels locaux (#137, M3).
// Sans dépendance Expo/React Native pour être testée unitairement sous node --test.
import {
  anyLocalNotificationEnabled,
  notificationWindow,
  planLocalNotifications,
  type LocalNotificationPrefs,
  type PlannedNotification,
} from './local-notifications.ts';
import type { Locale, Occurrence } from './shared.ts';

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined';

export function mapPermissionStatus(status: string, canAskAgain = true): NotificationPermissionState {
  if (status === 'granted') return 'granted';
  // Sur Android 13+, avant toute demande, l'OS renvoie status='denied' avec canAskAgain=true.
  if (status === 'denied' && !canAskAgain) return 'denied';
  return 'undetermined';
}

export interface NotificationSyncDriver {
  ensureHandler(): void;
  getPermission(): Promise<NotificationPermissionState>;
  ensureChannel(): Promise<void>;
  cancelAll(): Promise<void>;
  schedule(item: PlannedNotification): Promise<void>;
  getLocale(): Locale;
  now?: () => Date;
}

export interface SyncParams {
  api: { occurrences(from: string, to: string): Promise<Occurrence[]> };
  today: string;
  demo: boolean;
  prefs: LocalNotificationPrefs;
}

/**
 * Sérialise les synchronisations de notifications locales : un second appel attend la fin de
 * l'écriture précédente et invalide tout appel encore en attente réseau, empêchant les doublons.
 * `clear` (déconnexion, #141) invalide aussitôt les appels en vol, puis annule dans la même file.
 * Une annulation refusée par le système est propagée : rien n'est reprogrammé par-dessus.
 */
export function createNotificationSync(driver: NotificationSyncDriver) {
  let generation = 0;
  let writeQueue: Promise<void> = Promise.resolve();

  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const run = writeQueue.then(task, task);
    writeQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  function clear(): Promise<void> {
    generation += 1;
    return enqueueWrite(() => driver.cancelAll());
  }

  async function sync(params: SyncParams): Promise<{ scheduled: number; permission: NotificationPermissionState }> {
    const current = ++generation;
    driver.ensureHandler();
    const permission = await driver.getPermission();

    if (params.demo || !anyLocalNotificationEnabled(params.prefs) || permission !== 'granted') {
      return enqueueWrite(async () => {
        if (current !== generation) return { scheduled: 0, permission };
        await driver.cancelAll();
        return { scheduled: 0, permission };
      });
    }

    const { from, to } = notificationWindow(params.today, 60);
    const occurrences = params.prefs.enabled ? await params.api.occurrences(from, to) : [];
    if (current !== generation) return { scheduled: 0, permission };

    const planned = planLocalNotifications(occurrences, params.prefs, {
      now: driver.now ? driver.now() : new Date(),
      lang: driver.getLocale(),
    });

    return enqueueWrite(async () => {
      if (current !== generation) return { scheduled: 0, permission };
      await driver.ensureChannel();
      await driver.cancelAll();
      let scheduled = 0;
      for (const item of planned) {
        if (current !== generation) break;
        await driver.schedule(item);
        scheduled += 1;
      }
      return { scheduled, permission };
    });
  }

  return { sync, clear };
}
