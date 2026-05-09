import { Link } from "wouter";
import { Plus, Globe, ArrowRight, Clock, CheckCircle, AlertCircle } from "lucide-react";
import { useListClients } from "@workspace/api-client-react";
import type { ClientWithCredentials } from "@workspace/api-client-react";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDistanceToNow, parseISO } from "date-fns";

function hasCredentials(client: ClientWithCredentials): boolean {
  const creds = client.credentials;
  if (!creds) return false;
  return !!(
    creds.ga4PropertyId ||
    creds.googleAdsCustomerId ||
    creds.metaAdsAccountId ||
    creds.googleSheetId
  );
}

export default function Clients() {
  const { data: clients, isLoading, error } = useListClients();

  return (
    <AppLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Clients</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {clients
                ? `${clients.length} client${clients.length !== 1 ? "s" : ""}`
                : "Manage your client accounts"}
            </p>
          </div>
          <Link href="/clients/new">
            <Button size="sm" className="gap-2" data-testid="button-add-client">
              <Plus className="w-4 h-4" />
              Add client
            </Button>
          </Link>
        </div>

        {isLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-card border border-border rounded-lg p-5">
                <Skeleton className="h-4 w-32 mb-2" />
                <Skeleton className="h-3 w-24 mb-4" />
                <Skeleton className="h-3 w-40" />
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="bg-destructive/8 border border-destructive/20 rounded-lg p-4 text-sm text-destructive">
            Failed to load clients. Please refresh.
          </div>
        )}

        {clients && clients.length === 0 && (
          <div className="text-center py-16 border border-dashed border-border rounded-lg">
            <div className="w-12 h-12 bg-muted rounded-full flex items-center justify-center mx-auto mb-4">
              <Globe className="w-5 h-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">No clients yet</p>
            <p className="text-xs text-muted-foreground mb-4">
              Add your first client to start tracking analytics.
            </p>
            <Link href="/clients/new">
              <Button size="sm" variant="outline" data-testid="button-add-first-client">
                Add your first client
              </Button>
            </Link>
          </div>
        )}

        {clients && clients.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(clients as ClientWithCredentials[]).map((client) => {
              const configured = hasCredentials(client);
              return (
                <div
                  key={client.id}
                  className="bg-card border border-border rounded-lg p-5 hover:border-primary/40 hover:shadow-sm transition-all"
                  data-testid={`card-client-${client.id}`}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="w-9 h-9 rounded-md bg-primary/8 flex items-center justify-center text-primary font-semibold text-sm shrink-0">
                      {client.name.charAt(0).toUpperCase()}
                    </div>
                    <div
                      className="flex items-center gap-1"
                      title={configured ? "Platform credentials configured" : "No credentials configured"}
                      data-testid={`health-${client.id}`}
                    >
                      {configured ? (
                        <CheckCircle className="w-3.5 h-3.5 text-green-500" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span className="text-xs text-muted-foreground">
                        {configured ? "Configured" : "Setup needed"}
                      </span>
                    </div>
                  </div>

                  <p
                    className="font-semibold text-foreground text-sm mb-0.5"
                    data-testid={`text-client-name-${client.id}`}
                  >
                    {client.name}
                  </p>
                  <p className="text-xs text-muted-foreground mb-4 truncate flex items-center gap-1">
                    <Globe className="w-3 h-3 shrink-0" />
                    {client.domain}
                  </p>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="w-3 h-3" />
                      {formatDistanceToNow(parseISO(client.updatedAt), { addSuffix: true })}
                    </div>
                    <Link href={`/clients/${client.id}`}>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-3 text-xs gap-1"
                        data-testid={`button-view-dashboard-${client.id}`}
                      >
                        View Dashboard
                        <ArrowRight className="w-3 h-3" />
                      </Button>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
