type Account = { id: string; role: string };
type Snapshot = { account: Account | null; epoch: number | string; recovering: boolean };

/** Memory-only delivery deduplication, never a persistent first-login flag. */
export function createMobileAccessAcknowledger(
  platform: string,
  current: () => Snapshot,
  deliver: (isCurrent: () => boolean) => Promise<void>,
) {
  const acknowledged = new Set<string>();
  const inFlight = new Map<string, Promise<void>>();

  return function acknowledge(): void {
    const snapshot = current();
    const account = snapshot.account;
    if ((platform !== "ios" && platform !== "android") || !account?.id ||
        account.role !== "care_seeker" || snapshot.recovering || acknowledged.has(account.id)) return;
    const key = `${snapshot.epoch}:${account.id}`;
    if (inFlight.has(key)) return;
    const isCurrent = () => {
      const latest = current();
      return latest.epoch === snapshot.epoch && latest.account?.id === account.id &&
        latest.account.role === "care_seeker" && !latest.recovering;
    };
    // Defer work so publication/login never waits for delivery or SecureStore.
    const work = Promise.resolve().then(async () => {
      if (!isCurrent()) return;
      await deliver(isCurrent);
      if (isCurrent()) acknowledged.add(account.id);
    }).catch(() => {
      // Retry on the next accepted authenticated refresh, without mobile UI.
    }).finally(() => {
      if (inFlight.get(key) === work) inFlight.delete(key);
    });
    inFlight.set(key, work);
  };
}
