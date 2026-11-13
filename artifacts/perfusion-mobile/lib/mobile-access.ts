type Account = { id: string; role: string };
type Snapshot = { account: Account | null; epoch: number | string; recovering: boolean };

/** Sample existing publication/refresh triggers at most once per 30 seconds.
 * No timer/polling: latest is an observation, not continuous activity or exact login.
 */
export function createMobileAccessAcknowledger(
  platform: string,
  current: () => Snapshot,
  deliver: (isCurrent: () => boolean) => Promise<void>,
  now: () => number = Date.now,
) {
  let acknowledged: { key: string; at: number } | undefined;
  const inFlight = new Map<string, Promise<void>>();

  return function acknowledge(): void {
    const snapshot = current();
    const account = snapshot.account;
    if ((platform !== "ios" && platform !== "android") || !account?.id ||
        !["care_seeker", "provider", "admin"].includes(account.role) || snapshot.recovering) return;
    const key = `${snapshot.epoch}:${account.id}`;
    if (acknowledged?.key === key && now() - acknowledged.at < 30_000) return;
    if (inFlight.has(key)) return;
    const isCurrent = () => {
      const latest = current();
      return latest.epoch === snapshot.epoch && latest.account?.id === account.id &&
        ["care_seeker", "provider", "admin"].includes(latest.account.role) && !latest.recovering;
    };
    // Defer work so publication/login never waits for delivery or SecureStore.
    const work = Promise.resolve().then(async () => {
      if (!isCurrent()) return;
      await deliver(isCurrent);
      if (isCurrent()) acknowledged = { key, at: now() };
    }).catch(() => {
      // Retry on the next accepted authenticated refresh, without mobile UI.
    }).finally(() => {
      if (inFlight.get(key) === work) inFlight.delete(key);
    });
    inFlight.set(key, work);
  };
}
