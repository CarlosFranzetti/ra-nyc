import type { QueryKey } from "@tanstack/react-query";

/**
 * Whether a query's answer may be written to localStorage.
 *
 * Artist answers are not: one is about 29 KB, the whole cache is serialised
 * synchronously on the main thread, and a stored answer outlives a change of
 * the resolver's rules. The server (database and edge) already remembers them
 * for far longer than a phone should.
 */
export function isPersistableKey(queryKey: QueryKey): boolean {
  const scope = queryKey[0];
  return !(typeof scope === "string" && scope.startsWith("artist"));
}
