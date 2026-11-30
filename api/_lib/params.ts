/**
 * Query-string hygiene shared by every handler that sits behind the edge cache.
 *
 * The edge's cache key is the whole query string, so a parameter the handler
 * ignores is still part of the key: `?zz=<random>` is a guaranteed miss and a
 * fresh trip to RA, Nominatim or SoundCloud every time. A handler therefore
 * accepts only the parameters it documents and answers anything else with a 400
 * that carries no Cache-Control header, so the refusal itself is never cached
 * and never reaches upstream.
 */

/** The names in `searchParams` that are not in `allowed`, in order, once each. */
export function unknownParams(
  searchParams: URLSearchParams,
  allowed: readonly string[],
): string[] {
  const seen = new Set<string>();
  for (const key of searchParams.keys()) {
    if (!allowed.includes(key)) seen.add(key);
  }
  return [...seen];
}

/**
 * The 400 body for unexpected parameters, or null when there are none. The
 * message is generic on purpose: it does not echo what the caller sent.
 */
export function unknownParamsError(
  searchParams: URLSearchParams,
  allowed: readonly string[],
): { error: string } | null {
  return unknownParams(searchParams, allowed).length > 0
    ? { error: "Unknown query parameter" }
    : null;
}
