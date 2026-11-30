import { createRoot } from "react-dom/client";
import { QueryClient, defaultShouldDehydrateQuery } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { ThemeProvider } from "./context/ThemeContext";
import { isLiveDay } from "./hooks/useEvents";
import { isPersistableKey } from "./lib/persistence";
import App from "./App";
import "./index.css";
import "./desktop.css";

const DAY_MS = 24 * 60 * 60 * 1000;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Keep results around long enough to be restored on the next visit;
      // gcTime shorter than maxAge would evict before the persister rehydrates.
      gcTime: DAY_MS,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

/**
 * Persist the query cache to localStorage.
 *
 * This is the single biggest perceived-speed win available: a returning visitor
 * sees the last day they looked at, and any artist they opened, painted from
 * disk on first frame rather than after a network round trip. TanStack still
 * revalidates in the background, so the data is never stale for long.
 *
 * `throttleTime` keeps us from writing to localStorage on every cache mutation —
 * serialising the whole cache is synchronous and would land on the main thread
 * mid-scroll.
 */
const persister = createSyncStoragePersister({
  storage: window.localStorage,
  key: "ra-nyc:query-cache",
  throttleTime: 2_000,
});

/**
 * Register the service worker — production only.
 *
 * In dev it would sit in front of Vite's module graph and serve stale chunks
 * against HMR, which is a genuinely confusing failure. `import.meta.env.PROD`
 * is compile-time, so the whole block is dropped from the dev bundle.
 *
 * Registered after `load` so it never competes with the first paint for
 * bandwidth: offline support helps the *next* visit, not this one.
 */
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch((error) => {
      // A failed registration is not a broken app, just one without offline.
      console.warn("[sw] registration failed", error);
    });
  });
}

createRoot(document.getElementById("root")!).render(
  <PersistQueryClientProvider
    client={queryClient}
    persistOptions={{
      persister,
      maxAge: DAY_MS,
      dehydrateOptions: {
        // A day outside the live window — a night reached through the calendar,
        // up to five years back — is not written to localStorage. It is looked
        // at once and never changes, so the next visit gains nothing from it,
        // while the cache is serialised whole and synchronously: a few dozen
        // old nights would grow every write on the main thread and push the
        // days that *are* worth painting from disk towards the browser's quota.
        // The service worker keeps those nights (`ra-history`), which is where
        // they belong.
        shouldDehydrateQuery: (query) => {
          if (!defaultShouldDehydrateQuery(query)) return false;
          // Artist answers stay in memory only (see `isPersistableKey`).
          if (!isPersistableKey(query.queryKey)) return false;
          const [scope, date] = query.queryKey;
          return !(scope === "events" && typeof date === "string" && !isLiveDay(date));
        },
      },
      // Bumping this string invalidates every persisted cache — do it whenever
      // an API response shape changes, or restored data will be the wrong shape.
      //
      // v3: not a shape change, a judgement change. The artist resolver was
      // rebuilt (sets found on station and club channels, the Archive no longer
      // accepting a bare name), and the server re-resolves every old answer
      // once. A phone holding yesterday's answer for Penelope in this cache
      // would go on showing it for a day regardless, which is the day the
      // owner opens the app to see whether it worked.
      //
      // v4: artist answers are no longer persisted at all. Old entries, 29 KB
      // each, are dropped with the bump.
      buster: "v4-no-artist",
    }}
  >
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </PersistQueryClientProvider>,
);
