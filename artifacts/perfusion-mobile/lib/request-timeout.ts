/** Bound ordinary HTTP requests without touching long-lived call/SSE connections. */
export async function fetchWithTimeout(
  input: string,
  options: RequestInit = {},
  timeoutMs = 30_000,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  else options.signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetcher(input, { ...options, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new Error("The request timed out. Check your connection and try again.");
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  }
}