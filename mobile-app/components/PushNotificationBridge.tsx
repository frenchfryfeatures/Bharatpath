import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthContext } from '@/context/AuthContext';
import {
  openInitialPushResponse,
  subscribeToPushEvents,
  setPushOwner,
  reportEveningActivity,
  syncPushDevice,
  type PushOpen,
} from '@/services/notifications/device';
import { notificationAction, forgetUnreadCount } from '@/services/api/notifications';
import { parseDestination, routeForDestination } from '@/services/notifications/destination';

/**
 * Registers this device for push and opens what a tapped push points at.
 *
 * Before 2026-11-23 every tap -- and every stale "last response" Android
 * replays on a cold start or a fresh sign-in -- pushed `/notifications`, so
 * the app opened on the inbox for no reason the user could see. Now only a
 * new, real tap navigates, and it goes where the message is about.
 */
export function PushNotificationBridge() {
  const { session } = useAuthContext();
  const router = useRouter();
  const userId = session?.userId;
  const initialChecked = useRef(false);

  useEffect(() => {
    setPushOwner(userId ?? null);
    if (!userId) return;
    let active = true;
    const open = ({ notificationId }: PushOpen) => {
      if (!notificationId || !active) return;
      notificationAction(notificationId, 'PUSH_OPEN')
        .then((item) => {
          if (!active) return;
          forgetUnreadCount();
          const parsed = parseDestination(item.destination);
          router.push((parsed ? routeForDestination(parsed) : '/notifications') as any);
        })
        .catch(() => {
          if (active) router.push('/notifications');
        });
    };
    const report = () => {
      if (new Date().getHours() >= 20 && active && AppState.currentState === 'active') {
        void reportEveningActivity(
          userId,
          () => active && AppState.currentState === 'active',
        ).catch(() => undefined);
      }
    };
    const timer = setInterval(report, 5 * 60_000);
    const sync = () =>
      syncPushDevice()
        .then((ready) => {
          if (ready) report();
        })
        .catch((error) => console.warn('[Notifications] device registration failed', error));
    sync();
    // The launch tap belongs to this process start, not to each sign-in.
    if (!initialChecked.current) {
      initialChecked.current = true;
      openInitialPushResponse(open).catch(() => undefined);
    }
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    const unsubscribe = subscribeToPushEvents(open);
    return () => {
      active = false;
      clearInterval(timer);
      appState.remove();
      unsubscribe();
    };
  }, [userId, router]);
  return null;
}
