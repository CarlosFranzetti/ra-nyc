import { useCallback, useEffect, useRef } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { noteDirectResizer, startingStages, type FlyerKind } from "@/lib/images";
import { currentNight } from "@/lib/night";
import type { EventsResponse } from "@/types/event";

const STALE_TIME = 5 * 60 * 1000;
const GC_TIME = 30 * 60 * 1000;

/**
 * How long a day outside the live window stays in memory once nothing is
 * looking at it.
 *
 * A past night does not change, so there is nothing to keep it warm for, and
 * the index now reaches five years back: a person paging through the calendar
 * could otherwise pile up a day of 60-event payloads for every month they
 * passed through. Ten minutes is long enough that stepping back to the night
 * you just left is instant, and short enough that the pile cannot form.
 */
const HISTORY_GC_TIME = 10 * 60 * 1000;

/**
 * The live window: the days the server keeps fresh and the app warms around.
 *
 * These two mirror `SEARCH_BEHIND_DAYS` and `SEARCH_AHEAD_DAYS` in
 * `api/_lib/ra.ts` and must change together. Inside it a day is one the search
 * index covers on its own, so neighbours are prefetched, flyers are warmed and
 * the query is persisted to disk. Outside it — a night someone reached through
 * the calendar, up to five years back — none of that applies: it is looked at
 * once, it never changes, and warming its neighbours would ask the server to
 * go and fetch four more old days that nobody has asked about, which is the
 * one thing the history index is built never to do.
 */
const LIVE_BEHIND_DAYS = 120;
const LIVE_AHEAD_DAYS = 45;

/**
 * Whether `date` (`yyyy-MM-dd`) is inside the live window around tonight.
 *
 * Compared as strings, which is correct for zero-padded ISO dates and avoids
 * parsing a naive date in the viewer's zone. Measured from `currentNight()` so
 * that it rolls over with the rest of the app, not at midnight.
 */
export function isLiveDay(date: string): boolean {
  const tonight = currentNight();
  const first = format(addDays(tonight, -LIVE_BEHIND_DAYS), "yyyy-MM-dd");
  const last = format(addDays(tonight, LIVE_AHEAD_DAYS), "yyyy-MM-dd");
  return date >= first && date <= last;
}

/**
 * Reads a day's listings from our own `/api/events` function rather than
 * hitting ra.co from the browser — see `api/_lib/ra.ts` for why.
 */
async function fetchEvents(date: string, signal?: AbortSignal): Promise<EventsResponse> {
  const res = await fetch(`/api/events?date=${date}`, { signal });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Failed to fetch events");
  }

  const data = (await res.json()) as EventsResponse;
  handToWorker(date, data);
  return data;
}

/**
 * Gives the service worker a listing it did not see arrive.
 *
 * A first visit asks for tonight before the worker controls the page, so the
 * worker never saved it; and since nothing is fetched on speculation any more,
 * nothing else filled its cache either. This hands over what was just
 * downloaded, for the price of one message and no request. A page the worker
 * already controls has nothing to hand over: its request went through it.
 *
 * Production only. In development no worker is registered, and
 * `serviceWorker.ready` would then never settle, holding every day's listing
 * in a promise that waits for ever.
 */
function handToWorker(date: string, data: EventsResponse): void {
  if (!import.meta.env.PROD) return;
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (navigator.serviceWorker.controller) return;
  if ((data as { stale?: boolean }).stale) return;
  void navigator.serviceWorker.ready
    .then((registration) => {
      registration.active?.postMessage({
        type: "seed-events",
        url: `/api/events?date=${date}`,
        body: JSON.stringify(data),
      });
    })
    .catch(() => undefined);
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function useEvents(date: string) {
  const queryClient = useQueryClient();

  // Nothing is fetched on speculation. A day's listing is prefetched when the
  // listener reaches for its chip (see `usePrefetchEvents`), and once they
  // have stepped from one day to another, the day beyond it in the direction
  // they are travelling — someone paging forward through the week is about to
  // want the next one, and that is something the app has *seen*, not guessed.
  // The first open prefetches no neighbour at all.
  //
  // Live days only: a night five years ago has no neighbours worth warming, and
  // each would make the server fetch and keep a day nobody asked for.
  const previous = useRef<string | null>(null);
  useEffect(() => {
    const from = previous.current;
    previous.current = date;
    if (from === null || from === date || !isLiveDay(date)) return;
    const direction = date > from ? 1 : -1;
    const next = format(addDays(new Date(`${date}T00:00:00`), direction), "yyyy-MM-dd");
    if (!isLiveDay(next) || isOffline()) return;
    void queryClient.prefetchQuery({
      queryKey: ["events", next],
      queryFn: () => fetchEvents(next),
      staleTime: STALE_TIME,
      networkMode: "always",
    });
  }, [date, queryClient]);

  return useQuery({
    queryKey: ["events", date],
    queryFn: ({ signal }) => fetchEvents(date, signal),
    staleTime: STALE_TIME,
    gcTime: isLiveDay(date) ? GC_TIME : HISTORY_GC_TIME,
    refetchOnWindowFocus: false,
    // Hold the previous day on screen while the next loads, instead of blanking
    // to a skeleton on every tap. The page must treat it as *not this day*:
    // `isPlaceholderData` is true for exactly as long as it is on screen, and
    // HomePage dims it, blocks taps on it and withholds its count.
    placeholderData: keepPreviousData,
    // Run the request even when the browser says it is offline. The default
    // ("online") pauses the query instead, and a paused query has no error and
    // is not fetching: the placeholder, which is the *previous* day, then sits
    // on screen under the new date for ever, undimmed, with its count in the
    // header. Asking anyway is what lets the service worker answer with a saved
    // copy of the night, and lets a failure surface as a failure.
    networkMode: "always",
    // Default is 3 retries with backoff; combined with the function's 10s
    // upstream timeout that spins for ~45s before the user is told anything.
    // And none at all when the browser already knows it is offline: a second
    // try a second later cannot succeed, and the person is waiting to be told.
    retry: (failureCount) =>
      failureCount < 1 && !isOffline(),
  });
}

/**
 * Shows the refreshed copy when the service worker says one arrived.
 *
 * The worker posts `events-updated` only when a revalidation actually changed
 * the day's listings, so this invalidates one query rather than polling. React
 * Query then refetches — and gets the copy the worker has just cached — so the
 * list corrects itself in place instead of on your next visit.
 */
export function useEventCacheUpdates(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return undefined;

    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; date?: string } | null;
      if (data?.type !== "events-updated" || !data.date) return;
      void queryClient.invalidateQueries({
        queryKey: ["events", data.date],
        exact: true,
      });
    };

    navigator.serviceWorker.addEventListener("message", onMessage);
    // Required, and easy to miss: a ServiceWorkerContainer only starts
    // delivering queued messages automatically when something assigns to
    // `onmessage`. With `addEventListener` alone the queue is never started and
    // nothing is ever delivered — the listener is attached, correct, and mute.
    // This cost a test run to find, which is the only reason it was found.
    navigator.serviceWorker.startMessages();

    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [queryClient]);
}

/**
 * Prefetch a day's listing when the listener reaches for its chip (pointerdown,
 * touchstart, focus, hover), before the tap actually lands. A past day outside
 * the live window is fetched only when it is selected.
 */
export function usePrefetchEvents() {
  const queryClient = useQueryClient();

  return (date: string) => {
    // Offline there is nothing to warm, and a prefetch started now would be the
    // first fetch of that day's query: it would be created paused, and the
    // query would stay paused when the person then taps the day.
    if (!isLiveDay(date) || isOffline()) return;
    void queryClient.prefetchQuery({
      queryKey: ["events", date],
      queryFn: () => fetchEvents(date),
      staleTime: STALE_TIME,
      networkMode: "always",
    });
  };
}

/**
 * Warmed once per session per URL — a card can fire `onMouseEnter` and
 * `onTouchStart` for the same event, and a slow drag across the list can
 * re-enter it more than once. Module-level, not per-hook-instance: the point
 * is one request per flyer regardless of how many cards or renders ask for it.
 */
const warmedImages = new Set<string>();

/**
 * How long a single flyer is allowed to hold up the queue.
 *
 * A batch advances when every image in it has settled, so one URL that never
 * loads and never errors — a CDN that accepts the connection and then sits on
 * it — would stall every flyer behind it for as long as the page is open. The
 * timeout is not about giving up on the image; the request is left running and
 * may still populate the cache. It is about the queue.
 */
const WARM_TIMEOUT_MS = 10_000;

/**
 * Pull one flyer into cache, resolving when it has settled either way.
 *
 * Plain `Image()` loads rather than `fetch()`: they're the exact requests
 * `EventThumb` itself makes (same URLs, same `referrerPolicy`), so the service
 * worker's `ra-img-v1` cache — or failing that, the browser's own HTTP cache —
 * has already done the work by the time the real `<img>` mounts.
 *
 * Mirrors `EventThumb`'s own direct-then-proxied order, and that is the whole
 * reason this is a shared function rather than two: hotlink protection that
 * blocks the direct load blocks it here too, so warming only the direct URL
 * would warm the one request that was never going to succeed and leave the
 * fallback — the one the card will actually end up showing — to happen live.
 */
function warmImage(imageUrl: string, kind: FlyerKind = "thumb"): Promise<void> {
  const key = `${kind}|${imageUrl}`;
  if (warmedImages.has(key)) return Promise.resolve();
  warmedImages.add(key);

  const stages = startingStages(imageUrl, kind);
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, WARM_TIMEOUT_MS);
    const settle = () => {
      clearTimeout(timer);
      resolve();
    };
    const attempt = (i: number) => {
      const stage = stages[i];
      if (!stage) return settle();
      const img = new Image();
      img.referrerPolicy = "no-referrer";
      img.onload = () => {
        if (stage.directResizer) noteDirectResizer(true);
        settle();
      };
      img.onerror = () => {
        if (stage.directResizer) noteDirectResizer(false);
        attempt(i + 1);
      };
      // srcset/sizes before src, so the browser picks once.
      if (stage.sizes) img.sizes = stage.sizes;
      if (stage.srcSet) img.srcset = stage.srcSet;
      img.src = stage.src;
    };
    attempt(0);
  });
}

/**
 * Warm a flyer on hover / touchstart, same trigger as `usePrefetchEvents`
 * above and `usePrefetchArtist` — by the time the tap that opens the detail
 * sheet lands, the image it's about to show eagerly has nothing left to wait
 * for.
 */
export function usePrefetchEventImage() {
  return useCallback((imageUrl: string | null | undefined) => {
    if (!imageUrl || conservativeConnection()) return;
    // The detail sheet shows the hero size, so that is what to warm; the card's
    // own thumbnail is already on screen by the time anyone touches it.
    void warmImage(imageUrl, "hero");
  }, []);
}

/**
 * How many flyers are fetched at once when warming: a couple, never a burst.
 * The thing in front of the listener (the next day's listing, a search, the
 * audio stream) must never queue behind a speculative batch.
 */
export const WARM_BATCH = 2;

/** How long the list must stay in view, page visible, before it counts as "using this day". */
export const INTENT_DWELL_MS = 6_000;

/** True when the connection says not to fetch anything nobody asked for. */
export function conservativeConnection(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  return Boolean(
    connection?.saveData ||
      connection?.effectiveType === "slow-2g" ||
      connection?.effectiveType === "2g",
  );
}

/**
 * Pull the rest of a night's thumbnails into cache — but only once the listener
 * has shown they are using this day.
 *
 * Nothing is fetched on speculation. On first open a card loads its own flyer
 * when it is within a screen of the viewport (see `EventThumb`), and that is
 * all. This hook is what happens *next*, and it waits for evidence:
 *
 * - they scrolled past the first screen, or
 * - the list has stayed in view, page visible, for `INTENT_DWELL_MS`.
 *
 * Then, a couple at a time, in list order, paused whenever the page is hidden,
 * it fills the cache behind the cards so the list stops assembling itself under
 * a thumb that is already moving. It does nothing on a connection that asks for
 * data to be saved (`saveData`) or is `slow-2g`/`2g`; scrolling itself still
 * loads whatever is about to come into view, because that card asked.
 *
 * Only ever the day on screen: it takes this day's URLs and cancels when they
 * change, so stepping along the rail never leaves another night's flyers queued.
 * A night outside the live window passes no URLs at all.
 */
export function useWarmDayImages(imageUrls: (string | null | undefined)[]): void {
  useEffect(() => {
    const pending = imageUrls.filter(
      (url): url is string =>
        typeof url === "string" && url !== "" && !warmedImages.has(`thumb|${url}`),
    );
    if (pending.length === 0 || conservativeConnection()) return undefined;

    let cancelled = false;
    let started = false;
    let dwell: ReturnType<typeof setTimeout> | undefined;

    const visible = () =>
      document.visibilityState === "hidden"
        ? new Promise<void>((resolve) => {
            const on = () => {
              if (document.visibilityState !== "hidden") {
                document.removeEventListener("visibilitychange", on);
                resolve();
              }
            };
            document.addEventListener("visibilitychange", on);
          })
        : Promise.resolve();

    const run = async () => {
      for (let i = 0; i < pending.length; i += WARM_BATCH) {
        await visible();
        if (cancelled || conservativeConnection()) return;
        await Promise.all(pending.slice(i, i + WARM_BATCH).map((url) => warmImage(url, "thumb")));
      }
    };

    const start = () => {
      if (started || cancelled) return;
      started = true;
      window.removeEventListener("scroll", onScroll, { capture: true });
      void run();
    };
    const onScroll = (e: Event) => {
      // Captured, so a list that is its own scroller (desktop) counts as well.
      const y = e.target instanceof Element ? e.target.scrollTop : window.scrollY;
      if (y > window.innerHeight * 0.75) start();
    };
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    dwell = setTimeout(start, INTENT_DWELL_MS);

    return () => {
      cancelled = true;
      window.removeEventListener("scroll", onScroll, { capture: true });
      if (dwell) clearTimeout(dwell);
    };
  }, [imageUrls]);
}
