/** HTTPS links reuse the existing account gate and Case File, without new UI. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const url = new URL(path, "https://perfusionhealth.com");
    if (url.protocol === "https:" && url.hostname !== "perfusionhealth.com") return "/";
    if (/^\/open-app(?:\/(?:dashboard|case-file))?\/?$/.test(url.pathname)) {
      const bookingId = url.searchParams.get("bookingId");
      return bookingId && /^[a-zA-Z0-9_-]{1,120}$/.test(bookingId)
        ? `/case-file/${encodeURIComponent(bookingId)}` : "/";
    }
    const match = url.pathname.match(/^\/(?:open-app\/)?case-file\/([a-zA-Z0-9_-]{1,120})\/?$/);
    if (match) return `/case-file/${encodeURIComponent(match[1])}`;
    return path;
  } catch { return "/"; }
}
