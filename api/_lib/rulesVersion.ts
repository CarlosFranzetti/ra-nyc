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
 * The server answers 400 to a value it could never have issued, so the
 * parameter cannot be used to mint endless cache keys and make the function do
 * the work again. An *older* version is a different matter: it is a phone still
 * running last week's copy of the app out of its service worker, and a 400
 * would turn every rules change into a broken artist sheet until that copy
 * updated. So an older number, like a missing one, is answered, with a short
 * edge lifetime. The versions are small integers, which bounds the keys an
 * outsider can mint to a handful.
 */
export const ARTIST_RULES_VERSION = "4";

export type RulesVersionCheck = "current" | "absent" | "wrong";

export function checkRulesVersion(value: string | null): RulesVersionCheck {
  if (value === null) return "absent";
  if (value === ARTIST_RULES_VERSION) return "current";
  // Digits only, no leading zero, and strictly older than this build's.
  if (/^[1-9]\d{0,3}$/.test(value) && Number(value) < Number(ARTIST_RULES_VERSION)) return "absent";
  return "wrong";
}
