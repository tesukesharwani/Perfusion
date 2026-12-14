export const DEFAULT_API_TIMEOUT_MS = 30_000;
export const FILE_TRANSFER_TIMEOUT_MS = 150_000;

const FILE_TRANSFER_PATH_PATTERN =
  /\/(?:upload|attachments|download|prescription-pdf|receipt|advisories\/submit)(?:\/|\?|$)/i;

/**
 * Keeps ordinary JSON API requests bounded at 30s while allowing multipart
 * file uploads and document/PDF downloads 150s for slow rural connections.
 */
export function resolveRequestTimeoutMs(
  path: string,
  options: RequestInit = {},
  explicitTimeoutMs?: number,
): number {
  if (typeof explicitTimeoutMs === "number" && explicitTimeoutMs > 0) {
    return explicitTimeoutMs;
  }
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (isFormData || FILE_TRANSFER_PATH_PATTERN.test(path)) {
    return FILE_TRANSFER_TIMEOUT_MS;
  }
  return DEFAULT_API_TIMEOUT_MS;
}

/** Bound ordinary HTTP requests without touching long-lived call/SSE connections. */
export async function fetchWithTimeout(
  input: string,
  options: RequestInit = {},
  timeoutMs = DEFAULT_API_TIMEOUT_MS,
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
    if (timedOut) {
      const isLongTransfer = timeoutMs >= FILE_TRANSFER_TIMEOUT_MS;
      throw new Error(
        isLongTransfer
          ? "The file transfer timed out on this connection. Check your signal and try again."
          : "The request timed out. Check your connection and try again.",
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  }
}
