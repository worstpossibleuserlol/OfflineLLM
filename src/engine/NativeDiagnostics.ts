import {
  addNativeLogListener,
  getBackendDevicesInfo,
  toggleNativeLog,
} from 'llama.rn';
import type { NativeBackendDeviceInfo } from 'llama.rn';

export type NativeLogEvent = { level: string; message: string };
type NativeLogListener = (event: NativeLogEvent) => void;

const listeners = new Set<NativeLogListener>();
let nativeSubscription: { remove: () => void } | null = null;
let loggingEnabled = false;
let enablingPromise: Promise<void> | null = null;

export async function getAvailableBackendDevices(): Promise<NativeBackendDeviceInfo[]> {
  return getBackendDevicesInfo();
}

/** Enable llama.rn native logs only while one or more consumers are subscribed. */
export async function subscribeToNativeLogs(
  listener: NativeLogListener,
): Promise<{ remove: () => Promise<void> }> {
  listeners.add(listener);

  if (!nativeSubscription) {
    nativeSubscription = addNativeLogListener((level, message) => {
      for (const current of listeners) {
        try {
          current({ level, message });
        } catch {
          // A consumer error must not interrupt other log subscribers.
        }
      }
    });
  }

  if (!loggingEnabled) {
    if (!enablingPromise) {
      enablingPromise = toggleNativeLog(true)
        .then(() => { loggingEnabled = true; })
        .catch((error: unknown) => {
          nativeSubscription?.remove();
          nativeSubscription = null;
          throw error;
        })
        .finally(() => { enablingPromise = null; });
    }
    await enablingPromise;
  }

  let active = true;
  return {
    remove: async () => {
      if (!active) return;
      active = false;
      listeners.delete(listener);
      if (listeners.size === 0) {
        nativeSubscription?.remove();
        nativeSubscription = null;
        if (loggingEnabled) {
          loggingEnabled = false;
          await toggleNativeLog(false);
        }
      }
    },
  };
}
