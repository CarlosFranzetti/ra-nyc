import { useCallback, useEffect } from "react";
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

  return (await res.json()) as EventsResponse;
}

export function useEvents(date: string) {
  const queryClient = useQueryClient();

  // Warm the next two days and the previous one. Most are edge-cache hits, so
  // this is cheap, and it's what makes stepping through the strip feel instant.
  //
  // Only for a day inside the live window, and only for neighbours inside it
  // too. A night five years ago has no neighbours worth warming — and each
  // would be a request that makes the server fetch and keep a day nobody asked
  // for.
  useEffect(() => {
    if (!isLiveDay(date)) return;
    const current = new Date(`${date}T00:00:00`);
    for (const offset of [1, 2, -1]) {
      const neighbour = format(addDays(current, offset), "yyyy-MM-dd");
      if (!isLiveDay(neighbour)) continue;
      void queryClient.prefetchQuery({
        queryKey: ["events", neighbour],
        queryFn: () => fetchEvents(neighbour),
        staleTime: STALE_TIME,
      });
    }
  }, [date, queryClient]);

  return useQuery({
    queryKey: ["events", date],
    queryFn: ({ signal }) => fetchEvents(date, signal),
    staleTime: STALE_TIME,
    gcTime: isLiveDay(date) ? GC_TIME : HISTORY_GC_TIME,
    refetchOnWindowFocus: false,
    // Hold the previous day on screen while the next loads, instead of blanking
    // to a skeleton on every tap.
    placeholderData: keepPreviousData,
    // Default is 3 retries with backoff; combined with the function's 10s
    // upstream timeout that spins for ~45s before the user is told anything.
    retry: 1,
  });
}

/**
 * How many nights ahead the opening scan covers, tonight included.
 *
 * A week, because that is the unit people plan a night out in — "what's on this
 * week" is the question, and answering it should not require tapping seven
 * chips and waiting at each one.
 */
export const SCAN_DAYS = 7;

/**
 * Refreshes the coming week once, on load.
 *
 * `useEvents` already warms the two days either side of wherever you are, which
 * makes stepping along the rail instant but only ever covers where you have
 * already been. This covers where you are going.
 *
 * The more important half is that it *refreshes*. Days are served
 * stale-while-revalidate by the service worker and the query cache is persisted
 * to localStorage, so a day you looked at last week comes back from disk,
 * through a worker that hands you its saved copy — two layers of stale, neither
 * of which had anything that showed you the fresh answer when it arrived. A
 * party announced since was simply missing, while search — which reads the
 * database — could find it. That is exactly the report this fixes, alongside
 * `announceUpdate` in the service worker.
 *
 * Which of the two React Query calls is used depends on whether the day is
 * already in the cache, and that distinction matters: `prefetchQuery` respects
 * `staleTime` and so does nothing for a day the cache believes is fresh — which
 * on a cold load restored from disk is most of them — while `refetchQueries`
 * does nothing for a day that has no query yet. Each covers what the other
 * cannot. See the note inside for why they are no longer both fired at once.
 *
 * Fired once per mount rather than on every date change — stepping through the
 * rail should not re-scan the week each time.
 */
export function useWeekScan(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const today = currentNight();
    const days = Array.from({ length: SCAN_DAYS }, (_, offset) =>
      format(addDays(today, offset), "yyyy-MM-dd"),
    );

    /**
     * Off the critical path, and one request per day rather than two.
     *
     * The first version fired fourteen requests synchronously on mount — a
     * `refetchQueries` *and* a `prefetchQuery` for each of seven days — while
     * the night you are actually looking at was still loading. On a phone that
     * is the scan competing with the screen, and the screen loses: the app got
     * visibly slower to become useful, which is the opposite of the point.
     *
     * Two changes. `refetchQueries` is asked for only when there is a query to
     * refetch, and `prefetchQuery` only when there is not — they were doing the
     * same job twice, and React Query deduped the overlap by luck rather than
     * by design. And the whole thing waits for the browser to be idle, so the
     * first paint and the current day's fetch have the network to themselves.
     *
     * `requestIdleCallback` where it exists, a timeout where it does not —
     * Safari only shipped it recently and this has to degrade rather than not
     * run at all.
     */
    const scan = () => {
      for (const day of days) {
        const key = ["events", day];
        if (queryClient.getQueryData(key)) {
          void queryClient.refetchQueries({ queryKey: key, exact: true });
        } else {
          void queryClient.prefetchQuery({
            queryKey: key,
            queryFn: () => fetchEvents(day),
            staleTime: STALE_TIME,
          });
        }
      }
    };

    const idle = window.requestIdleCallback;
    if (typeof idle === "function") {
      const handle = idle(scan, { timeout: 2_000 });
      return () => window.cancelIdleCallback?.(handle);
    }
    const timer = setTimeout(scan, 600);
    return () => clearTimeout(timer);
  }, [queryClient]);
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

/** Prefetch on hover / touchstart, before the tap actually lands. */
export function usePrefetchEvents() {
  const queryClient = useQueryClient();

  return (date: string) => {
    void queryClient.prefetchQuery({
      queryKey: ["events", date],
      queryFn: () => fetchEvents(date),
      staleTime: STALE_TIME,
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
    if (!imageUrl) return;
    // The detail sheet shows the hero size, so that is what to warm; the card's
    // own thumbnail is already on screen by the time anyone touches it.
    void warmImage(imageUrl, "hero");
  }, []);
}

/**
 * How many flyers are fetched at once.
 *
 * Five, and the number is not arbitrary: browsers hold about six concurrent
 * connections per host, so a batch of five leaves one free for the thing you
 * are actually waiting on — the next day's `/api/events`, a search, the audio
 * stream. Firing all of a busy Saturday's sixty flyers at once does not make
 * them arrive sooner; it makes them arrive in a queue of the browser's
 * choosing, with the API stuck behind them.
 *
 * It also bounds memory. Sixty decoded flyers at once is real memory on a
 * phone; five in flight, resolved and released before the next five start, is
 * not.
 */
export const WARM_BATCH = 5;

/**
 * Pull a whole night's flyers into cache, five at a time, in list order.
 *
 * The problem this solves is the one you see rather than measure: flyers
 * arriving *while you scroll*, each card filling in a beat after it appears, so
 * the list is visibly assembling itself under your thumb. `loading="lazy"` is
 * what causes it — it is the right default for not fetching sixty images nobody
 * asked for, and the wrong behaviour once a night is on screen and the only
 * question left is how fast you can get down it.
 *
 * So the cards stay lazy and the cache is filled behind them. By the time a
 * card scrolls into range its `<img>` still makes a request, but that request
 * is a cache hit and resolves without a network round trip — which is the part
 * you could see.
 *
 * **In list order**, because that is the order they will be needed, and
 * **five at a time**, because the point is to be finished before you get there
 * rather than to start everything at once. A batch waits for the previous one
 * to settle.
 *
 * Three things it declines to do:
 *
 * - **On a metered connection, nothing.** `saveData` means someone is paying
 *   per megabyte, and speculatively fetching sixty flyers they may never scroll
 *   to is exactly what that setting is asking us not to do. The cards still
 *   load theirs lazily, as before.
 * - **Not before the screen is ready.** Deferred to idle with a short backstop,
 *   for the reason the week scan learned: the first paint and the day's own
 *   fetch should have the network to themselves. A warm that competes with the
 *   listings makes the app slower to become useful in order to make it smoother
 *   afterwards, which is the wrong trade in the first second.
 * - **Nothing already warm.** The set is module-level and per session, so
 *   stepping back to a day you have already seen costs no requests at all.
 *
 * Cancels on a date change. Stepping along the rail should not leave three
 * nights of flyers queued ahead of the one you are looking at — the requests
 * already issued are left to finish and populate the cache, but no further
 * batch starts.
 */
export function useWarmDayImages(imageUrls: (string | null | undefined)[]): void {
  useEffect(() => {
    const pending = imageUrls.filter(
      // `url != null && url !== ""` rather than `Boolean(url)`: a type predicate
      // has to narrow by a check the compiler can follow into `warmedImages.has`,
      // which takes a string.
      (url): url is string =>
        typeof url === "string" && url !== "" && !warmedImages.has(`thumb|${url}`),
    );
    if (pending.length === 0) return undefined;

    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    if (connection?.saveData) return undefined;

    let cancelled = false;

    const run = async () => {
      for (let i = 0; i < pending.length; i += WARM_BATCH) {
        if (cancelled) return;
        await Promise.all(pending.slice(i, i + WARM_BATCH).map((url) => warmImage(url, "thumb")));
      }
    };

    const idle = window.requestIdleCallback;
    if (typeof idle === "function") {
      const handle = idle(() => void run(), { timeout: 400 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback?.(handle);
      };
    }
    const timer = setTimeout(() => void run(), 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [imageUrls]);
}
