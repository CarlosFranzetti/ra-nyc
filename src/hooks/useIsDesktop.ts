import { useSyncExternalStore } from "react";
import { DESKTOP_QUERY } from "@/lib/desktopQuery";

/**
 * Is this the desktop layout? See `lib/desktopQuery.ts` for what that means.
 *
 * `useSyncExternalStore` rather than state plus an effect, so the first render
 * already has the right answer: a hook that starts `false` and flips after
 * mount would paint the phone layout for one frame on every desktop load.
 * Where `matchMedia` does not exist (a unit test, a very old browser) the
 * answer is the phone layout, which is the safe one.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(watchDesktop, isDesktopNow, () => false);
}

/** Calls `onChange` whenever the answer may have changed; returns the unsubscribe. */
export function watchDesktop(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** The answer right now. False wherever there is no `matchMedia` to ask. */
export function isDesktopNow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(DESKTOP_QUERY).matches;
}
