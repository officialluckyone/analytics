import { useState } from "react";
import { useParams, Link } from "wouter";
import { useAuth } from "@clerk/react";
import { useQuery, useQueries } from "@tanstack/react-query";
import {
  getClientGoogleAds,
  getGetClientGoogleAdsQueryKey,
} from "@workspace/api-client-react";
import type { PlatformError } from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import {
  BarChart, Bar, LabelList, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { format, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import type { GoogleAdsDataExtended, CampaignRow, GoogleAdsDailyPoint } from "@/lib/extended-types";
import {
  type OverviewMode,
  MODE_CONFIG,
  buildSlots,
  niceMax,
  RotatedTick,
  PeriodSelector,
} from "@/lib/chart-utils";

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
function fmt$(n: number) { return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtPct(n: number) { return n.toFixed(2) + "%"; }

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function KpiCard({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 shadow-sm transition-all hover:shadow-md hover:border-border/80">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">{label}</p>
      {loading ? <Skeleton className="h-6 w-20" /> : <p className="text-xl font-bold text-foreground">{value}</p>}
    </div>
  );
}

export default function ClientGoogleAdsPage() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const { getToken } = useAuth();
  const [mode, setMode] = useState<OverviewMode>("12w");
  const [customStart, setCustomStart] = useState(() => format(subDays(new Date(), 29), "yyyy-MM-dd"));
  const [customEnd, setCustomEnd] = useState(() => format(new Date(), "yyyy-MM-dd"));

  const isCustom = mode === "custom";
  const slots = isCustom ? [] : buildSlots(mode as Exclude<OverviewMode, "custom">);
  const modeLabel = isCustom
    ? `${customStart} – ${customEnd}`
    : MODE_CONFIG[mode as Exclude<OverviewMode, "custom">].label;

  async function fetchCustom() {
    const token = await getToken();
    const url = `/api/clients/${clientId}/google-ads?period=custom&startDate=${customStart}&endDate=${customEnd}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json() as Promise<GoogleAdsDataExtended>;
  }

  const customQ = useQuery({
    queryKey: ["custom-gads", clientId, customStart, customEnd],
    queryFn: fetchCustom,
    enabled: isCustom && !!clientId,
    retry: 0,
  });

  const slotResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientGoogleAdsQueryKey(clientId, params),
      queryFn: () => getClientGoogleAds(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const isLoading = isCustom ? customQ.isLoading : slotResults.some((r) => r.isLoading);

  const latestResult = isCustom ? customQ : slotResults[slotResults.length - 1];
  const isUnconfigured = !isLoading && !!latestResult?.isError && (latestResult.error as ApiError)?.status === 422;
  const isGenericError = !isLoading && !!latestResult?.isError && !isUnconfigured;

  function getSlotAds(i: number): GoogleAdsDataExtended | null {
    const d = slotResults[i]?.data;
    return d && !isPlatformError(d) ? d as GoogleAdsDataExtended : null;
  }

  const latestAds: GoogleAdsDataExtended | null = isCustom
    ? (customQ.data && !isPlatformError(customQ.data) ? customQ.data as GoogleAdsDataExtended : null)
    : getSlotAds(slots.length - 1);

  const trendData = isCustom
    ? (latestAds ? [{
        label: modeLabel,
        spend: latestAds.spendUsd,
        clicks: latestAds.clicks,
        impressions: latestAds.impressions,
        conversions: latestAds.conversions ?? null,
      }] : [])
    : slots.map(({ label }, i) => {
        const ads = getSlotAds(i);
        return {
          label,
          spend: ads?.spendUsd ?? null,
          clicks: ads?.clicks ?? null,
          impressions: ads?.impressions ?? null,
          conversions: ads?.conversions ?? null,
        };
      });

  const dailySeries: GoogleAdsDailyPoint[] = latestAds?.dailySeries ?? [];
  const campaignList: CampaignRow[] = latestAds?.campaignList ?? [];

  function handleRefresh() {
    if (isCustom) { customQ.refetch(); }
    else { slotResults.forEach((r) => r.refetch()); }
  }

  return (
    <ClientLayout>
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Google Ads</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Campaign performance &amp; spend detail</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <PeriodSelector
              mode={mode} setMode={setMode}
              customStart={customStart} setCustomStart={setCustomStart}
              customEnd={customEnd} setCustomEnd={setCustomEnd}
            />
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleRefresh} disabled={isLoading}>
              <RefreshCw className={cn("w-3.5 h-3.5", isLoading && "animate-spin")} />
            </Button>
          </div>
        </div>

        {isLoading && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Skeleton className="h-80 rounded-lg" />
              <Skeleton className="h-80 rounded-lg" />
            </div>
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
              <p className="text-xs text-muted-foreground mt-0.5">{(latestResult?.error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {!isLoading && !isUnconfigured && !isGenericError && !!latestAds && (
          <div className="space-y-5">
            {/* KPI cards from latest slot */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard label="Spend" value={fmt$(latestAds.spendUsd)} />
              <KpiCard label="Clicks" value={fmtNum(latestAds.clicks)} />
              <KpiCard label="Impressions" value={fmtNum(latestAds.impressions)} />
              <KpiCard label="CTR" value={fmtPct(latestAds.ctr)} />
              <KpiCard label="CPC" value={fmt$(latestAds.cpc)} />
              <KpiCard label="Conversions" value={latestAds.conversions != null ? fmtNum(latestAds.conversions) : "—"} />
              <KpiCard label="Conv. Rate" value={latestAds.conversionRate != null ? fmtPct(latestAds.conversionRate) : "—"} />
              <KpiCard label="CPL" value={latestAds.cpl != null && latestAds.cpl > 0 ? fmt$(latestAds.cpl) : "—"} />
            </div>

            {/* Trend charts: Spend + Clicks + Impressions + Conversions */}
            {trendData.length > 0 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                      Ad Spend ($) — {modeLabel}
                    </p>
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={trendData} margin={{ top: 20, right: 4, left: -10, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                        <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.map((d) => d.spend))]} />
                        <Tooltip formatter={(v: number) => fmt$(v)} />
                        <Bar dataKey="spend" name="Spend" fill="hsl(38,92%,50%)" radius={[3, 3, 0, 0]}>
                          <LabelList dataKey="spend" position="top"
                            style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                            formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmt$(v) : ""} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                      Clicks — {modeLabel}
                    </p>
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                        <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.map((d) => d.clicks))]} />
                        <Tooltip formatter={(v: number) => fmtNum(v)} />
                        <Bar dataKey="clicks" name="Clicks" fill="hsl(217,91%,60%)" radius={[3, 3, 0, 0]}>
                          <LabelList dataKey="clicks" position="top"
                            style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                            formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                      Impressions — {modeLabel}
                    </p>
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                        <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.map((d) => d.impressions))]} />
                        <Tooltip formatter={(v: number) => fmtNum(v)} />
                        <Bar dataKey="impressions" name="Impressions" fill="hsl(199,89%,48%)" radius={[3, 3, 0, 0]}>
                          <LabelList dataKey="impressions" position="top"
                            style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                            formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                      Conversions — {modeLabel}
                    </p>
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                        <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.map((d) => d.conversions))]} />
                        <Tooltip formatter={(v: number) => fmtNum(v)} />
                        <Bar dataKey="conversions" name="Conversions" fill="hsl(142,71%,45%)" radius={[3, 3, 0, 0]}>
                          <LabelList dataKey="conversions" position="top"
                            style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                            formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {/* Daily spend chart (latest period detail) */}
            {dailySeries.length > 0 && (
              <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Daily Spend &amp; Clicks (latest period)
                </p>
                <ResponsiveContainer width="100%" height={260}>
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
              <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-sm font-semibold text-foreground">Campaigns (latest period)</p>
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
              <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                <p className="text-sm font-semibold text-foreground mb-3">Campaigns (latest period)</p>
                <div className="h-24 flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
                  No campaign breakdown available for this period.
                </div>
              </div>
            )}

            {latestAds.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {latestAds.period.label}
                {latestAds.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
