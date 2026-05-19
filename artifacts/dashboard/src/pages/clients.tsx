import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Plus, Globe, Clock, CheckCircle, AlertCircle } from "lucide-react";
import { useMe } from "@/hooks/use-me";
import { useListClients, useGetClientSummary, getGetClientSummaryQueryKey } from "@workspace/api-client-react";

import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDistanceToNow, parseISO } from "date-fns";
import { cn } from "@/lib/utils";

function isConfigured(credentialsConfigured: boolean): boolean {
  return credentialsConfigured;
}

function fmtNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

import { currencySymbol } from "@/lib/currency";

function fmtMoneyShort(n: number, currency: string) {
  const sym = currencySymbol(currency);
  if (n === 0) return `${sym}0`;
  if (currency === "IDR") {
    if (n >= 1_000_000) return `${sym}${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${sym}${(n / 1_000).toFixed(0)}k`;
    return `${sym}${Math.round(n)}`;
  }
  if (n >= 1_000) return `${sym}${(n / 1_000).toFixed(1)}k`;
  return `${sym}${n.toFixed(0)}`;
}

interface ClientLogoProps {
  logoUrl?: string | null;
  domain: string;
  name: string;
  size?: number;
}

function ClientLogo({ logoUrl, domain, name, size = 36 }: ClientLogoProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);

  const letter = name.charAt(0).toUpperCase();
  const faviconSrc = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;

  const useUploadedLogo = !!logoUrl && !logoFailed;
  const useFavicon = !useUploadedLogo && !faviconFailed;

  if (!useUploadedLogo && !useFavicon) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-md bg-primary/8 flex items-center justify-center text-primary font-semibold text-sm shrink-0"
      >
        {letter}
      </div>
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-md bg-muted flex items-center justify-center shrink-0 overflow-hidden"
    >
      <img
        src={useUploadedLogo ? logoUrl! : faviconSrc}
        alt={name}
        onError={useUploadedLogo ? () => setLogoFailed(true) : () => setFaviconFailed(true)}
        className="w-full h-full object-contain p-1"
      />
    </div>
  );
}

interface InsightChipProps {
  label: string;
  value: string;
  loading: boolean;
}

function InsightChip({ label, value, loading }: InsightChipProps) {
  return (
    <div className="flex flex-col items-center gap-0.5 min-w-0 flex-1">
      <span className="text-[10px] text-muted-foreground uppercase tracking-wide leading-none whitespace-nowrap">
        {label}
      </span>
      {loading ? (
        <Skeleton className="h-3.5 w-10 mt-0.5" />
      ) : (
        <span className="text-xs font-semibold text-foreground leading-none">{value}</span>
      )}
    </div>
  );
}

interface ClientCardProps {
  client: {
    id: number;
    name: string;
    domain: string;
    logoUrl?: string | null;
    currency?: string;
    credentialsConfigured: boolean;
    updatedAt: string;
  };
}

function ClientCard({ client }: ClientCardProps) {
  const [, navigate] = useLocation();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const active = hovered || focused;
  const configured = isConfigured(client.credentialsConfigured);

  const summaryParams = { period: "last4weeks" as const };
  const { data: summary, isLoading: summaryLoading } = useGetClientSummary(
    client.id,
    summaryParams,
    { query: { enabled: active && configured, queryKey: getGetClientSummaryQueryKey(client.id, summaryParams) } },
  );

  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => navigate(`/clients/${client.id}`)}
      onKeyDown={(e) => e.key === "Enter" && navigate(`/clients/${client.id}`)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className="group relative bg-card border border-border rounded-lg p-5 hover:border-primary/40 hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid={`card-client-${client.id}`}
    >
      <div className="flex items-start justify-between mb-3">
        <ClientLogo logoUrl={client.logoUrl} domain={client.domain} name={client.name} />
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

      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <Clock className="w-3 h-3" />
        {formatDistanceToNow(parseISO(client.updatedAt), { addSuffix: true })}
      </div>

      {/* Hover overlay — covers card content with key insights without changing card size */}
      <div
        aria-hidden={!active}
        className={cn(
          "absolute inset-0 rounded-lg bg-card p-5 flex flex-col transition-all duration-200 ease-out",
          active
            ? "opacity-100 translate-y-0 pointer-events-auto"
            : "opacity-0 translate-y-1 pointer-events-none",
        )}
      >
        <div className="flex items-center gap-3 mb-4">
          <ClientLogo logoUrl={client.logoUrl} domain={client.domain} name={client.name} size={32} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-foreground text-sm truncate leading-tight">{client.name}</p>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide leading-tight mt-0.5">
              Last 4 weeks
            </p>
          </div>
        </div>

        <div className="flex-1 flex items-center">
          <div className="w-full flex items-center justify-between gap-2">
            <InsightChip
              label="Sessions"
              value={!configured ? "—" : summary ? fmtNum(summary.totalTraffic) : "—"}
              loading={configured && summaryLoading && !summary}
            />
            <div className="w-px h-7 bg-border shrink-0" />
            <InsightChip
              label="Leads"
              value={!configured ? "—" : summary ? fmtNum(summary.totalConversions) : "—"}
              loading={configured && summaryLoading && !summary}
            />
            <div className="w-px h-7 bg-border shrink-0" />
            <InsightChip
              label="Ad Spend"
              value={!configured ? "—" : summary ? (summary.totalAdSpend > 0 ? fmtMoneyShort(summary.totalAdSpend, client.currency ?? "AUD") : "—") : "—"}
              loading={configured && summaryLoading && !summary}
            />
            <div className="w-px h-7 bg-border shrink-0" />
            <InsightChip
              label="CPL"
              value={!configured ? "—" : summary ? (summary.costPerLead > 0 ? fmtMoneyShort(summary.costPerLead, client.currency ?? "AUD") : "—") : "—"}
              loading={configured && summaryLoading && !summary}
            />
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground text-center mt-3">
          Click to open dashboard →
        </p>
      </div>
    </div>
  );
}

export default function Clients() {
  const { data: clients, isLoading, error } = useListClients();
  const { isOwner } = useMe();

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
          {isOwner && (
            <Link href="/clients/new">
              <Button size="sm" className="gap-2" data-testid="button-add-client">
                <Plus className="w-4 h-4" />
                Add client
              </Button>
            </Link>
          )}
        </div>

        {isLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-card border border-border rounded-lg p-5">
                <Skeleton className="h-9 w-9 rounded-md mb-3" />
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
              {isOwner
                ? "Add your first client to start tracking analytics."
                : "No clients have been assigned to your account yet."}
            </p>
            {isOwner && (
              <Link href="/clients/new">
                <Button size="sm" variant="outline" data-testid="button-add-first-client">
                  Add your first client
                </Button>
              </Link>
            )}
          </div>
        )}

        {clients && clients.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {clients.map((client) => (
              <ClientCard key={client.id} client={client} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
