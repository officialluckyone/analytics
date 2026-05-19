import { useGetCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";
import type { CurrentUser } from "@workspace/api-client-react";
import { useAuth } from "@clerk/react";

/**
 * Loads the authenticated user's role + assigned client IDs from the API.
 * Gated on a signed-in Clerk session so we don't hit /me as anonymous.
 */
export function useMe() {
  const { isLoaded, isSignedIn } = useAuth();
  const enabled = isLoaded && isSignedIn;
  const q = useGetCurrentUser({
    query: {
      enabled,
      queryKey: getGetCurrentUserQueryKey(),
      staleTime: 60_000,
    },
  });
  return {
    isLoading: enabled && q.isLoading,
    /** True when /me failed (e.g. 403 unprovisioned user) so callers can show a NoAccess screen instead of an infinite spinner. */
    isError: q.isError,
    error: q.error,
    me: q.data as CurrentUser | undefined,
    isOwner: q.data?.role === "owner",
    isManager: q.data?.role === "manager",
    isClientUser: q.data?.role === "client_user",
    /** True for owners and managers — anyone who sees a client list */
    canSeeClientList: q.data?.role === "owner" || q.data?.role === "manager",
  };
}
