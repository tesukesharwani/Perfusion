export interface DecodedCursor {
  k: string;
  id: string;
}

export interface ParsedPagination {
  enabled: boolean;
  limit: number;
  cursor: DecodedCursor | null;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export class PaginationCursorError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "PaginationCursorError";
  }
}

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;

export function encodeListCursor(cursor: DecodedCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeListCursor(raw?: string | null): DecodedCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<DecodedCursor>;
    if (typeof parsed?.k !== "string" || typeof parsed?.id !== "string" || !parsed.id.trim()) {
      throw new Error("Invalid cursor shape");
    }
    return { k: parsed.k, id: parsed.id };
  } catch {
    throw new PaginationCursorError("Invalid pagination cursor. Please reload the list.");
  }
}

export function parsePaginationQuery(query: Record<string, unknown>): ParsedPagination {
  const hasLimit = query.limit !== undefined && query.limit !== "";
  const hasCursor = query.cursor !== undefined && query.cursor !== "";
  if (!hasLimit && !hasCursor) {
    return { enabled: false, limit: DEFAULT_PAGE_LIMIT, cursor: null };
  }

  let limit = DEFAULT_PAGE_LIMIT;
  if (hasLimit) {
    const parsed = Number.parseInt(String(query.limit), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      throw new PaginationCursorError("Invalid limit parameter. Must be a positive integer.");
    }
    limit = Math.min(parsed, MAX_PAGE_LIMIT);
  }

  const cursor = hasCursor ? decodeListCursor(String(query.cursor)) : null;
  return { enabled: true, limit, cursor };
}

export function timestampSortKey(value: Date | string | null | undefined): string {
  if (!value) return "1970-01-01T00:00:00.000Z";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "1970-01-01T00:00:00.000Z" : date.toISOString();
}

/**
 * Deterministically orders items by (sortKey, id) and slices a single cursor page.
 * Guarantees zero duplicates and zero omissions across consecutive pages even when
 * multiple rows share the exact same timestamp or name.
 */
export function paginateOrderedItems<T>(
  items: readonly T[],
  options: {
    limit: number;
    cursor: DecodedCursor | null;
    direction?: "desc" | "asc";
    getSortKey: (item: T) => string;
    getId: (item: T) => string;
  },
): PaginatedResult<T> {
  const direction = options.direction ?? "desc";
  const factor = direction === "desc" ? -1 : 1;

  const sorted = [...items].sort((a, b) => {
    const ka = options.getSortKey(a);
    const kb = options.getSortKey(b);
    if (ka !== kb) return ka < kb ? -1 * factor : 1 * factor;
    const ida = options.getId(a);
    const idb = options.getId(b);
    if (ida === idb) return 0;
    return ida < idb ? -1 * factor : 1 * factor;
  });

  const filtered = options.cursor
    ? sorted.filter((item) => {
        const k = options.getSortKey(item);
        const id = options.getId(item);
        if (direction === "desc") {
          return k < options.cursor!.k || (k === options.cursor!.k && id < options.cursor!.id);
        }
        return k > options.cursor!.k || (k === options.cursor!.k && id > options.cursor!.id);
      })
    : sorted;

  const page = filtered.slice(0, options.limit);
  const hasMore = filtered.length > options.limit;
  const last = page[page.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeListCursor({ k: options.getSortKey(last), id: options.getId(last) })
      : null;

  return { items: page, nextCursor, hasMore };
}
