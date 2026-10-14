import { apiFetch } from "@/hooks/useApi";
import { getPushDeviceId } from "@/lib/push-device";
import type { PushTokenType } from "expo-callkit-telecom";

interface PendingRegistration {
  token: string;
  tokenType: PushTokenType;
  controller: AbortController;
  promise: Promise<void>;
}

function retryDelay(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener("abort", finish, { once: true });
  });
}

/** One authenticated account lifecycle; no tokens are logged or persisted here. */
export function createNativeCallRegistration(
  platform: string,
  isCurrentAccount: () => boolean,
) {
  let disposed = false;
  let pending: PendingRegistration | null = null;

  const register = (token: string, tokenType: PushTokenType): Promise<void> => {
    if (disposed || !isCurrentAccount()) return Promise.resolve();
    // This repair is Android-only; retain the existing iOS registration behavior.
    if (platform !== "android") {
      return getPushDeviceId().then(async (deviceId) => {
        if (disposed || !isCurrentAccount()) return;
        await apiFetch("/api/push/mobile-token", {
          method: "POST",
          body: JSON.stringify({ token, platform, tokenType, deviceId }),
        });
      });
    }
    if (pending?.token === token && pending.tokenType === tokenType) return pending.promise;
    // A rotated token must not leave an old retry running.
    pending?.controller.abort();
    const registration: PendingRegistration = {
      token, tokenType, controller: new AbortController(), promise: Promise.resolve(),
    };
    pending = registration;
    const current = () => !disposed && !registration.controller.signal.aborted && isCurrentAccount();
    registration.promise = (async () => {
      const deviceId = await getPushDeviceId();
      for (let attempt = 0; attempt < 3 && current(); attempt++) {
        try {
          const response = await apiFetch("/api/push/mobile-token", {
            method: "POST",
            signal: registration.controller.signal,
            body: JSON.stringify({ token, platform, tokenType, deviceId }),
          });
          const body = await response.json().catch(() => null);
          if (!current()) return;
          if (response.ok && body?.success === true) return;
          console.warn("[native-calls] Native push registration was not confirmed", {
            httpStatus: response.status, attempt: attempt + 1,
          });
          // Retry transport/server failures, not authentication or validation failures.
          if (!response.ok && response.status < 500 &&
              response.status !== 408 && response.status !== 429) return;
        } catch {
          if (!current()) return;
          console.warn("[native-calls] Native push registration request failed", {
            attempt: attempt + 1,
          });
        }
        if (attempt < 2 && current()) {
          await retryDelay(attempt === 0 ? 1000 : 3000, registration.controller.signal);
        }
      }
    })().catch(() => {
      if (current()) console.warn("[native-calls] Could not prepare native push registration");
    }).finally(() => {
      if (pending === registration) pending = null;
    });
    return registration.promise;
  };

  return {
    register,
    dispose: () => {
      disposed = true;
      pending?.controller.abort();
    },
  };
}
