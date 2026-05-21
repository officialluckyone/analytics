import { QueryClient } from "@tanstack/react-query";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";

/** Default background polling interval for live dashboard data. */
export const DASHBOARD_REFETCH_MS = 5 * 60_000;

/**
 * How long persisted query data is allowed to live in localStorage before it
 * is considered too old to rehydrate on app open. 7 days per product spec.
 */
export const PERSIST_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

// Background refresh defaults for the whole app.
//   staleTime - how long a successful response is considered fresh. We treat
//     it as fresh for 5 minutes so navigating between dashboard tabs / pages
//     does not trigger a redundant fetch immediately, but the data is
//     considered "stale" in time for the polling interval to take over.
//   gcTime - react-query evicts inactive queries from the in-memory cache
//     after this long. Must be >= PERSIST_MAX_AGE_MS, otherwise a query that
//     was hydrated from localStorage but is not currently subscribed will be
//     wiped from memory before it ever gets a chance to feed the UI.
//   refetchOnWindowFocus / refetchOnReconnect - quietly pull fresh data when
//     the user comes back to the tab or regains connectivity, riding on the
//     server's existing 15-minute LRU cache to stay friendly to upstreams.
//   retry - one extra attempt is enough for transient blips; react-query
//     keeps the last successful `data` even after a later refetch fails,
//     which is what powers the "show stale data + amber pill" behaviour.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      gcTime: PERSIST_MAX_AGE_MS,
      retry: 1,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
});

/**
 * Persists the react-query cache to localStorage so that opening the
 * dashboard shows the last-known numbers instantly, then quietly refreshes
 * in the background. `undefined` in non-browser contexts (tests / SSR) so
 * callers can safely fall back to the in-memory client only.
 */
export const queryPersister =
  typeof window !== "undefined" && typeof window.localStorage !== "undefined"
    ? createSyncStoragePersister({
        storage: window.localStorage,
        key: "datalens-rq-cache-v1",
        // Throttle disk writes - the dashboard mutates the cache often
        // (polling, manual refresh, prefetch); 1s coalescing is plenty.
        throttleTime: 1000,
      })
    : undefined;
