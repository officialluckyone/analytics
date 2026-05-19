import { useState } from "react";
import { useParams, Link } from "wouter";
import {
  useGetClientGoogleAds,
  getGetClientGoogleAdsQueryKey,
} from "@workspace/api-client-react";
import type { GoogleAdsData } from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { addWeeks, addMonths, startOfWeek, format } from "date-fns";
import { cn } from "@/lib/utils";
import type { GoogleAdsDataExtended, CampaignRow, GoogleAdsDailyPoint } from "@/lib/extended-types";

type PeriodMode = "weekly" | "monthly";

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
function fmt$(n: number) { return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtPct(n: number) { return n.toFixed(2) + "%"; }

function getDefaultPeriodParams(mode: PeriodMode) {
  const now = new Date();
  if (mode === "weekly") {
    const ws = startOfWeek(now, { weekStartsOn: 1 });
    return { period: "weekly" as const, date: format(ws, "yyyy-MM-dd") };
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

export default function ClientGoogleAdsPage() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const [mode, setMode] = useState<PeriodMode>("weekly");

  const params = getDefaultPeriodParams(mode);

  const { data, isLoading, isError, error, refetch } = useGetClientGoogleAds(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientGoogleAdsQueryKey(clientId, params) },
  });

  const ads = !isError ? data as GoogleAdsDataExtended | undefined : undefined;
  const isUnconfigured = isError && (error as ApiError)?.status === 422;
  const isGenericError = isError && !isUnconfigured;

  const dailySeries: GoogleAdsDailyPoint[] = ads?.dailySeries ?? [];
  const campaignList: CampaignRow[] = ads?.campaignList ?? [];

  return (
    <ClientLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Google Ads</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Campaign performance &amp; spend detail</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-md border border-border overflow-hidden bg-background">
              {(["weekly", "monthly"] as PeriodMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0 capitalize",
                    mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                  )}
                >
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
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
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
              <p className="text-sm font-semibold text-foreground">Google Ads not connected</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                No Google Ads account has been configured for this client. Add the customer ID in Settings to start seeing data here.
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
              <p className="text-sm font-medium">Google Ads unavailable</p>
              <p className="text-xs text-muted-foreground mt-0.5">{(error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {ads && (
          <div className="space-y-5">
            {/* KPI cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard label="Spend" value={fmt$(ads.spendUsd)} loading={isLoading} />
              <KpiCard label="Clicks" value={fmtNum(ads.clicks)} loading={isLoading} />
              <KpiCard label="Impressions" value={fmtNum(ads.impressions)} loading={isLoading} />
              <KpiCard label="CTR" value={fmtPct(ads.ctr)} loading={isLoading} />
              <KpiCard label="CPC" value={fmt$(ads.cpc)} loading={isLoading} />
              <KpiCard label="Conversions" value={ads.conversions != null ? fmtNum(ads.conversions) : "—"} loading={isLoading} />
              <KpiCard label="Conv. Rate" value={ads.conversionRate != null ? fmtPct(ads.conversionRate) : "—"} loading={isLoading} />
              <KpiCard label="CPL" value={ads.cpl != null && ads.cpl > 0 ? fmt$(ads.cpl) : "—"} loading={isLoading} />
            </div>

            {/* Daily spend chart */}
            {dailySeries.length > 0 && (
              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Daily Spend &amp; Clicks
                </p>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={dailySeries} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                    <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis yAxisId="left" tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: number, name: string) => name === "Spend" ? fmt$(v) : fmtNum(v)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar yAxisId="left" dataKey="spendUsd" name="Spend" fill="hsl(38,92%,50%)" radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="right" dataKey="clicks" name="Clicks" fill="hsl(217,91%,60%)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Campaigns table */}
            {campaignList.length > 0 ? (
              <div className="bg-card border border-border rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-sm font-semibold text-foreground">Campaigns</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs" data-testid="table-campaigns">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border">
                        {["Campaign", "Spend", "Impressions", "Clicks", "CTR", "CPC", "Conv.", "Conv. Rate", "CPL"].map((h) => (
                          <th key={h} className="text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {campaignList.map((c, i) => (
                        <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/20">
                          <td className="px-4 py-2.5 font-medium text-foreground max-w-[200px] truncate">{c.name}</td>
                          <td className="px-4 py-2.5 text-foreground whitespace-nowrap">{fmt$(c.spendUsd)}</td>
                          <td className="px-4 py-2.5 text-foreground">{fmtNum(c.impressions)}</td>
                          <td className="px-4 py-2.5 text-foreground">{fmtNum(c.clicks)}</td>
                          <td className="px-4 py-2.5 text-foreground">{fmtPct(c.ctr)}</td>
                          <td className="px-4 py-2.5 text-foreground">{fmt$(c.cpc)}</td>
                          <td className="px-4 py-2.5 text-foreground">{fmtNum(c.conversions)}</td>
                          <td className="px-4 py-2.5 text-foreground">{fmtPct(c.conversionRate)}</td>
                          <td className="px-4 py-2.5 text-foreground">{c.cpl > 0 ? fmt$(c.cpl) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-sm font-semibold text-foreground mb-3">Campaigns</p>
                <div className="h-24 flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
                  No campaign breakdown available for this period.
                </div>
              </div>
            )}

            {ads.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {ads.period.label}
                {ads.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
