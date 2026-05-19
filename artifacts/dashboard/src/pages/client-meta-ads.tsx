import { useState } from "react";
import { useParams, Link } from "wouter";
import {
  useGetClientMetaAds,
  getGetClientMetaAdsQueryKey,
} from "@workspace/api-client-react";
import type { MetaAdsData } from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { startOfWeek, format } from "date-fns";
import { cn } from "@/lib/utils";
import type { MetaAdsDataExtended, MetaDailyPoint } from "@/lib/extended-types";

type PeriodMode = "weekly" | "monthly";

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
function fmt$(n: number) { return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtPct(n: number) { return n.toFixed(2) + "%"; }

function getParams(mode: PeriodMode) {
  const now = new Date();
  if (mode === "weekly") {
    return { period: "weekly" as const, date: format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd") };
  }
  return { period: "monthly" as const, month: format(now, "yyyy-MM") };
}

function KpiCard({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-lg p-4">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">{label}</p>
      {loading ? <Skeleton className="h-6 w-20" /> : <p className="text-xl font-bold text-foreground">{value}</p>}
    </div>
  );
}

export default function ClientMetaAdsPage() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const [mode, setMode] = useState<PeriodMode>("weekly");

  const params = getParams(mode);
  const { data, isLoading, isError, error, refetch } = useGetClientMetaAds(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientMetaAdsQueryKey(clientId, params) },
  });

  const meta = !isError ? data as MetaAdsDataExtended | undefined : undefined;
  const isUnconfigured = isError && (error as ApiError)?.status === 422;
  const isGenericError = isError && !isUnconfigured;
  const dailySeries: MetaDailyPoint[] = meta?.dailySeries ?? [];

  return (
    <ClientLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Meta Ads</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Facebook &amp; Instagram ad performance</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-md border border-border overflow-hidden bg-background">
              {(["weekly", "monthly"] as PeriodMode[]).map((m) => (
                <button key={m} onClick={() => setMode(m)}
                  className={cn("px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0",
                    mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                  {m === "weekly" ? "This Week" : "This Month"}
                </button>
              ))}
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => refetch()} disabled={isLoading}>
              <RefreshCw className={cn("w-3.5 h-3.5", isLoading && "animate-spin")} />
            </Button>
          </div>
        </div>

        {isLoading && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
            </div>
            <Skeleton className="h-52 rounded-lg" />
          </div>
        )}

        {isUnconfigured && (
          <div className="bg-card border border-border rounded-xl p-10 flex flex-col items-center text-center gap-4">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
              <WifiOff className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">Meta Ads not connected</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                No Meta Ads account has been configured for this client. Add the account ID and access token in Settings to start seeing data here.
              </p>
            </div>
            <Link href={`/clients/${clientId}/settings`}>
              <Button size="sm" variant="outline">Go to Settings</Button>
            </Link>
          </div>
        )}

        {isGenericError && (
          <div className="bg-muted border border-border rounded-lg p-5 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">Meta Ads unavailable</p>
              <p className="text-xs text-muted-foreground mt-0.5">{(error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {meta && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard label="Spend" value={fmt$(meta.spendUsd)} />
              <KpiCard label="Impressions" value={fmtNum(meta.impressions)} />
              <KpiCard label="Reach" value={fmtNum(meta.reach)} />
              <KpiCard label="Clicks" value={fmtNum(meta.clicks)} />
              <KpiCard label="CTR" value={fmtPct(meta.ctr)} />
              <KpiCard label="CPC" value={fmt$(meta.cpc)} />
              <KpiCard label="CPM" value={fmt$(meta.cpm)} />
              {meta.conversions != null && (
                <KpiCard label="Leads" value={fmtNum(meta.conversions)} />
              )}
            </div>

            {dailySeries.length > 0 && (
              <div className="space-y-4">
                <div className="bg-card border border-border rounded-lg p-5">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Daily Spend &amp; Impressions
                  </p>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={dailySeries} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(v: string) => v.slice(5)} />
                      <YAxis yAxisId="left" tick={{ fontSize: 10 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(v: number, name: string) => name === "Spend" ? fmt$(v) : fmtNum(v)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar yAxisId="left" dataKey="spendUsd" name="Spend" fill="hsl(199,89%,48%)" radius={[3, 3, 0, 0]} />
                      <Bar yAxisId="right" dataKey="impressions" name="Impressions" fill="hsl(286,65%,52%)" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="bg-card border border-border rounded-lg p-5">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Daily Clicks &amp; Leads
                  </p>
                  <ResponsiveContainer width="100%" height={180}>
                    <BarChart data={dailySeries} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(v: string) => v.slice(5)} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="clicks" name="Clicks" fill="hsl(217,91%,60%)" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="conversions" name="Leads" fill="hsl(142,71%,45%)" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {meta.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {meta.period.label}
                {meta.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
