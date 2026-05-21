import { QueryClient } from "@tanstack/react-query";

// Background refresh defaults for the whole app.
//   staleTime — how long a successful response is considered fresh. We treat
//     it as fresh for 5 minutes so navigating between dashboard tabs / pages
//     does not trigger a redundant fetch immediately, but the data is
//     considered "stale" in time for the polling interval to take over.
//   refetchOnWindowFocus / refetchOnReconnect — quietly pull fresh data when
//     the user comes back to the tab or regains connectivity, riding on the
//     server's existing 15-minute LRU cache to stay friendly to upstreams.
//   retry — one extra attempt is enough for transient blips; react-query
//     keeps the last successful `data` even after a later refetch fails,
//     which is what powers the "show stale data + amber pill" behaviour.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
});

/** Default background polling interval for live dashboard data. */
export const DASHBOARD_REFETCH_MS = 5 * 60_000;
