import { createLiveKitAdapter } from "./livekitAdapter.js";
import { createNotificationAdapter } from "./notificationAdapter.js";
import { createPiAdapter } from "./piAdapter.js";
import { walletAdapter } from "./walletAdapter.js";

function featureEnabled(name: string | undefined): boolean {
  return name?.toLowerCase() === "true";
}

const piEnabled = featureEnabled(process.env.FEATURE_PI_ENABLED);
const livekitEnabled = featureEnabled(process.env.FEATURE_LIVEKIT_ENABLED);
const notificationsEnabled = featureEnabled(process.env.FEATURE_NOTIFICATIONS_ENABLED);

export const adapters = {
  pi: createPiAdapter(piEnabled),
  livekit: createLiveKitAdapter(livekitEnabled),
  notification: createNotificationAdapter(notificationsEnabled),
  wallet: walletAdapter
};

export const adapterStatus = {
  pi: { enabled: piEnabled, stub: true },
  livekit: { enabled: livekitEnabled, stub: true },
  notifications: { enabled: notificationsEnabled, stub: true }
};
