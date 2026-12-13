// Couche native isolée pour les notifications locales Android & iOS (expo-notifications).
// Aucun appel réseau vers un serveur push tiers : tout est planifié localement sur l'appareil.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  createNotificationSync,
  mapPermissionStatus,
  type NotificationPermissionState,
  type SyncParams,
} from './notification-sync';
import { locale } from './shared';
import { m } from './texts';

export type { NotificationPermissionState };

const CHANNEL_ID = 'kalende-reminders';

let handlerConfigured = false;

function ensureHandler() {
  if (handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: m('localNotif.channelName'),
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: '#1d4ed8',
  });
}

export async function getNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    const current = await Notifications.getPermissionsAsync();
    return mapPermissionStatus(current.status, current.canAskAgain);
  } catch {
    return 'undetermined';
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    ensureHandler();
    await ensureAndroidChannel();
    const result = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: false,
        allowSound: true,
      },
    });
    return result.status === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

const reminders = createNotificationSync({
  ensureHandler,
  getPermission: getNotificationPermission,
  ensureChannel: ensureAndroidChannel,
  cancelAll: () => Notifications.cancelAllScheduledNotificationsAsync(),
  schedule: async (item) => {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: item.title,
        body: item.body,
        data: { source: item.key.startsWith('monthly:') ? 'kalende-monthly' : 'kalende-due', dueDate: item.dueDate },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: item.triggerAt,
        channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
      },
    });
  },
  getLocale: locale,
});

export const syncLocalNotifications: (params: SyncParams) => Promise<{
  scheduled: number;
  permission: NotificationPermissionState;
}> = reminders.sync;

/** Annule tous les rappels, y compris ceux d'une synchronisation en cours. Rejette si le système refuse. */
export const clearLocalNotifications: () => Promise<void> = reminders.clear;

export async function sendLocalTestNotification(): Promise<void> {
  ensureHandler();
  await ensureAndroidChannel();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: m('localNotif.testTitle'),
      body: m('localNotif.testBody'),
      data: { source: 'kalende-test' },
    },
    trigger: null,
  });
}
