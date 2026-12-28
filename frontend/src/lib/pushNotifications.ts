import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { firebaseApp } from "@/lib/firebase";
import { registerDeviceToken, unregisterDeviceToken } from "@/lib/api";

let foregroundListenerStarted = false;

export function pushNotificationsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_FEATURE_PUSH_ENABLED?.toLowerCase() === "true";
}

export async function enablePushNotifications(): Promise<string | null> {
  if (!pushNotificationsEnabled() || !firebaseApp || typeof window === "undefined") return null;
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return null;
  if (!(await isSupported())) return null;

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return null;

  const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
  await navigator.serviceWorker.ready;
  registration.active?.postMessage({
    type: "FIREBASE_CONFIG",
    config: {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
    }
  });

  const messaging = getMessaging(firebaseApp);
  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim();
  if (!vapidKey) return null;

  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration
  });
  await registerDeviceToken(token);

  if (!foregroundListenerStarted) {
    foregroundListenerStarted = true;
    onMessage(messaging, () => {
      window.dispatchEvent(new CustomEvent("chavoda-notification"));
    });
  }
  return token;
}

export async function disablePushNotifications(token: string): Promise<void> {
  await unregisterDeviceToken(token);
}
