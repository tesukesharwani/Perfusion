import assert from "node:assert/strict";
import test from "node:test";
import {
  paginateOrderedItems,
  PaginationCursorError,
  parsePaginationQuery,
  timestampSortKey,
} from "./cursor-pagination";

test("omitting limit and cursor keeps pagination disabled for backward compatibility", () => {
  const parsed = parsePaginationQuery({});
  assert.equal(parsed.enabled, false);
  assert.equal(parsed.cursor, null);
});

test("rejects malformed cursors and non-positive limits with 400 error", () => {
  assert.throws(() => parsePaginationQuery({ cursor: "not-valid-json" }), PaginationCursorError);
  assert.throws(() => parsePaginationQuery({ limit: "0" }), PaginationCursorError);
  assert.throws(() => parsePaginationQuery({ limit: "-5" }), PaginationCursorError);
});

test("cursor pagination traverses all records with identical timestamps without duplicates or omissions", () => {
  const sameTime = "2026-12-01T10:00:00.000Z";
  const records = [
    { id: "b-01", createdAt: "2026-12-02T10:00:00.000Z" },
    { id: "b-02", createdAt: sameTime },
    { id: "b-03", createdAt: sameTime },
    { id: "b-04", createdAt: sameTime },
    { id: "b-05", createdAt: "2026-11-30T10:00:00.000Z" },
  ];

  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;

  while (true) {
    const parsed = parsePaginationQuery({ limit: "2", ...(cursor ? { cursor } : {}) });
    const result = paginateOrderedItems(records, {
      limit: parsed.limit,
      cursor: parsed.cursor,
      direction: "desc",
      getSortKey: (r) => timestampSortKey(r.createdAt),
      getId: (r) => r.id,
    });
    pages += 1;
    seen.push(...result.items.map((r) => r.id));
    if (!result.hasMore) {
      assert.equal(result.nextCursor, null);
      break;
    }
    assert.ok(result.nextCursor);
    cursor = result.nextCursor;
  }

  assert.equal(pages, 3);
  assert.equal(seen.length, records.length);
  assert.equal(new Set(seen).size, records.length);
  assert.deepEqual(seen, ["b-01", "b-04", "b-03", "b-02", "b-05"]);
});
