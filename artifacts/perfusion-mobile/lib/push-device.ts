import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { loginDiagnostic, skipLoginDiagnosticStep } from "./ios-login-diagnostics";

const KEY = "perfusion_push_device_id";
let deviceIdPromise: Promise<string> | null = null;

function createDeviceId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function getPushDeviceId(): Promise<string> {
  if (!deviceIdPromise) {
    loginDiagnostic("installation.begin");
    deviceIdPromise = (async () => {
      if (Platform.OS === "web") {
        try {
          const storage = globalThis.localStorage;
          if (!storage) throw new Error("Local storage is unavailable");
          const saved = storage.getItem(KEY);
          if (saved) return saved;
          const id = createDeviceId();
          storage.setItem(KEY, id);
          return id;
        } catch {
          throw new Error("This browser cannot save an installation identity. Enable local storage and try again.");
        }
      }
      let readPending = false;
      try {
        if (skipLoginDiagnosticStep("skipInstallationRead", "installation.read.skipped")) {
          // Do not mint a replacement identity or perform writes/API calls.
          // Dependent work remains paused until the next process/reproduction.
          return await new Promise<string>(() => {});
        }
        loginDiagnostic("installation.read.begin");
        readPending = true;
        const saved = await SecureStore.getItemAsync(KEY);
        readPending = false;
        loginDiagnostic("installation.read.end");
        if (saved) {
          loginDiagnostic("installation.end");
          return saved;
        }
        const id = createDeviceId();
        loginDiagnostic("installation.write.begin");
        await SecureStore.setItemAsync(KEY, id);
        loginDiagnostic("installation.write.end");
        loginDiagnostic("installation.end");
        return id;
      } catch {
        if (readPending) loginDiagnostic("installation.read.failed");
        throw new Error("This device cannot securely save its installation identity. Check device storage and try again.");
      }
    })().catch((error) => {
      loginDiagnostic("installation.failed");
      deviceIdPromise = null;
      throw error;
    });
  }
  return deviceIdPromise;
}