/**
 * The version of the rules `/api/artist` answers by, and the one place it is
 * bumped.
 *
 * `RESOLVER_EPOCH` and `DOSSIER_VERSION` retire what the *database* holds. The
 * edge keeps a response for a week fresh and a month stale, and knows nothing
 * of either, so a DJ opened yesterday would keep the old answer long after the
 * rules changed. The edge's cache key is the URL, so the client puts this in
 * it (`/api/artist?id=..&name=..&v=<this>`) and a new value is a new URL.
 *
 * **Bump it in the same change as `RESOLVER_EPOCH` or `DOSSIER_VERSION`, and
 * change the client's copy (`src/hooks/useArtist.ts`) with it.**
 *
 * The server answers 400 to any other value, so the parameter cannot be used to
 * mint endless cache keys and make the function do the work again; a value that
 * is merely absent is an old client, and is served with a short edge lifetime.
 */
export const ARTIST_RULES_VERSION = "4";

export type RulesVersionCheck = "current" | "absent" | "wrong";

export function checkRulesVersion(value: string | null): RulesVersionCheck {
  if (value === null) return "absent";
  return value === ARTIST_RULES_VERSION ? "current" : "wrong";
}
