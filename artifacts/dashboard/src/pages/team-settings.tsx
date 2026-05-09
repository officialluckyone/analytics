import { useGetGoogleAuthStatus, useDisconnectGoogle, getGetGoogleAuthStatusQueryKey } from "@workspace/api-client-react";
import { queryClient } from "@/lib/queryClient";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCircle, XCircle, ExternalLink, Unlink } from "lucide-react";
import { formatDistanceToNow, parseISO } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@clerk/react";
import { useState } from "react";

export default function TeamSettings() {
  const { data: status, isLoading } = useGetGoogleAuthStatus({
    query: { queryKey: getGetGoogleAuthStatusQueryKey() },
  });
  const disconnect = useDisconnectGoogle();
  const { toast } = useToast();
  const { getToken } = useAuth();
  const [isConnecting, setIsConnecting] = useState(false);

  async function handleConnect() {
    setIsConnecting(true);
    try {
      const token = await getToken();
      const res = await fetch("/api/auth/google", {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      });
      if (!res.ok) {
        toast({ title: "Error", description: "Could not start Google login. Please try again.", variant: "destructive" });
        return;
      }
      const { url } = await res.json();
      window.location.href = url;
    } catch {
      toast({ title: "Error", description: "Could not start Google login. Please try again.", variant: "destructive" });
    } finally {
      setIsConnecting(false);
    }
  }

  function handleDisconnect() {
    disconnect.mutate(
      undefined,
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetGoogleAuthStatusQueryKey() });
          toast({ title: "Disconnected", description: "Google account has been disconnected." });
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to disconnect.", variant: "destructive" });
        },
      }
    );
  }

  return (
    <AppLayout>
      <div className="p-6 max-w-xl mx-auto">
        <div className="mb-6">
          <h1 className="text-xl font-semibold text-foreground">Settings</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Platform connections and team configuration</p>
        </div>

        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-9 h-9 rounded-md bg-blue-50 flex items-center justify-center shrink-0">
              <svg viewBox="0 0 24 24" className="w-5 h-5" xmlns="http://www.w3.org/2000/svg">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Google Account</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Used for GA4, Google Ads, and Google Sheets integrations across all clients.
              </p>
            </div>
          </div>

          {isLoading && (
            <div className="space-y-2 mb-4">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-48" />
            </div>
          )}

          {status && (
            <div className="mb-4">
              {status.connected ? (
                <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-md px-3 py-2" data-testid="status-google-connected">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>
                    Connected
                    {status.updatedAt && (
                      <span className="text-green-600 ml-1 text-xs">
                        &mdash; {formatDistanceToNow(parseISO(status.updatedAt), { addSuffix: true })}
                      </span>
                    )}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted border border-border rounded-md px-3 py-2" data-testid="status-google-disconnected">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Not connected</span>
                </div>
              )}

              {status.connected && status.scope && (
                <p className="text-xs text-muted-foreground mt-2 break-all">
                  <span className="font-medium">Scopes: </span>{status.scope}
                </p>
              )}
            </div>
          )}

          <div className="flex gap-3">
            {status?.connected ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleConnect}
                  className="gap-2"
                  data-testid="button-reconnect-google"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Reconnect
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDisconnect}
                  disabled={disconnect.isPending}
                  className="gap-2 text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5"
                  data-testid="button-disconnect-google"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  {disconnect.isPending ? "Disconnecting..." : "Disconnect"}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                onClick={handleConnect}
                disabled={isConnecting}
                className="gap-2"
                data-testid="button-connect-google"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {isConnecting ? "Opening Google…" : "Connect Google account"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
