import type { QueryClient } from "@tanstack/react-query";

/** Cancel first: a late response must not repopulate a new account's cache. */
export function clearSessionQueries(client: QueryClient) {
  void client.cancelQueries();
  client.clear();
}