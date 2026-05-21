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
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { format, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import type { GoogleAdsDataExtended, CampaignRow, GoogleAdsDailyPoint } from "@/lib/extended-types";
import {
  type OverviewMode,
  MODE_CONFIG,
  buildSlots,
  RotatedTick,
  PeriodSelector,
  ChartCard,
  TooltipCard,
  TrendBarChart,
  LEGEND_STYLE,
  CHART_COLORS,
} from "@/lib/chart-utils";

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
import { formatMoney, useClientCurrency, currencySymbol } from "@/lib/currency";
function fmtPct(n: number) { return n.toFixed(2) + "%"; }

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function isNotTracked(d: unknown): boolean {
  return typeof d === "object" && d !== null && "notTracked" in d && (d as { notTracked?: boolean }).notTracked === true;
}

function KpiCard({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 shadow-sm transition-all hover:shadow-md hover:border-border/80">
      <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{label}</p>
      {loading ? <Skeleton className="h-6 w-20" /> : <p className="text-xl font-bold text-foreground tabular-nums">{value}</p>}
    </div>
  );
}

export default function ClientGoogleAdsPage() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const currency = useClientCurrency(clientId);
  const fmt$ = (n: number) => formatMoney(n, currency);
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
  const isNotTrackedView = !isLoading && !latestResult?.isError && isNotTracked(latestResult?.data);

  function getSlotAds(i: number): GoogleAdsDataExtended | null {
    const d = slotResults[i]?.data;
    return d && !isPlatformError(d) ? d as GoogleAdsDataExtended : null;
  }

  const latestAds: GoogleAdsDataExtended | null = isCustom
    ? (customQ.data && !isPlatformError(customQ.data) ? customQ.data as GoogleAdsDataExtended : null)
    : getSlotAds(slots.length - 1);

  // Aggregate KPIs across the selected period; recompute rate metrics from
  // summed totals so they remain mathematically correct.
  const aggAds = (() => {
    if (isCustom) return latestAds;
    const all = slots.map((_, i) => getSlotAds(i)).filter((x): x is GoogleAdsDataExtended => x !== null);
    if (!all.length) return null;
    const spendUsd = all.reduce((a, g) => a + (g.spendUsd ?? 0), 0);
    const clicks = all.reduce((a, g) => a + (g.clicks ?? 0), 0);
    const impressions = all.reduce((a, g) => a + (g.impressions ?? 0), 0);
    const conversions = all.reduce((a, g) => a + (g.conversions ?? 0), 0);
    const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
    const cpc = clicks > 0 ? spendUsd / clicks : 0;
    const conversionRate = clicks > 0 ? (conversions / clicks) * 100 : null;
    const cpl = conversions > 0 ? spendUsd / conversions : null;
    const base = latestAds ?? all[all.length - 1];
    return {
      ...base, spendUsd, clicks, impressions, conversions,
      ctr, cpc, conversionRate, cpl,
    } as GoogleAdsDataExtended;
  })();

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
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Skeleton className="h-80 rounded-xl" />
              <Skeleton className="h-80 rounded-xl" />
            </div>
          </div>
        )}

        {isUnconfigured && (
          <div className="bg-card border border-border rounded-xl p-10 flex flex-col items-center text-center gap-4 shadow-sm">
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

        {isNotTrackedView && (
          <div className="bg-card border border-border rounded-xl p-10 flex flex-col items-center text-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
              <WifiOff className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">Google Ads not tracked</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                This client doesn't run Google Ads. Turn on tracking in Settings if that changes.
              </p>
            </div>
            <Link href={`/clients/${clientId}/settings`}>
              <Button size="sm" variant="outline">Go to Settings</Button>
            </Link>
          </div>
        )}

        {isGenericError && (
          <div className="bg-muted border border-border rounded-xl p-5 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">Google Ads unavailable</p>
              <p className="text-xs text-muted-foreground mt-0.5">{(latestResult?.error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {!isLoading && !isUnconfigured && !isGenericError && !isNotTrackedView && !!aggAds && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard label="Spend" value={fmt$(aggAds.spendUsd)} />
              <KpiCard label="Clicks" value={fmtNum(aggAds.clicks)} />
              <KpiCard label="Impressions" value={fmtNum(aggAds.impressions)} />
              <KpiCard label="CTR" value={fmtPct(aggAds.ctr)} />
              <KpiCard label="CPC" value={fmt$(aggAds.cpc)} />
              <KpiCard label="Conversions" value={aggAds.conversions != null ? fmtNum(aggAds.conversions) : "—"} />
              <KpiCard label="Conv. Rate" value={aggAds.conversionRate != null ? fmtPct(aggAds.conversionRate) : "—"} />
              <KpiCard label="CPL" value={aggAds.cpl != null && aggAds.cpl > 0 ? fmt$(aggAds.cpl) : "—"} />
            </div>

            {trendData.length > 0 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ChartCard title={`Ad Spend (${currencySymbol(currency).trim()}) — ${modeLabel}`}>
                    <TrendBarChart
                      data={trendData}
                      dataKey="spend"
                      name="Spend"
                      color={CHART_COLORS.googleAds}
                      height={300}
                      valueFormatter={fmt$}
                    />
                  </ChartCard>

                  <ChartCard title={`Clicks — ${modeLabel}`}>
                    <TrendBarChart
                      data={trendData}
                      dataKey="clicks"
                      name="Clicks"
                      color={CHART_COLORS.sessions}
                      height={300}
                      valueFormatter={fmtNum}
                    />
                  </ChartCard>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ChartCard title={`Impressions — ${modeLabel}`}>
                    <TrendBarChart
                      data={trendData}
                      dataKey="impressions"
                      name="Impressions"
                      color={CHART_COLORS.metaAds}
                      height={300}
                      valueFormatter={fmtNum}
                    />
                  </ChartCard>

                  <ChartCard title={`Conversions — ${modeLabel}`}>
                    <TrendBarChart
                      data={trendData}
                      dataKey="conversions"
                      name="Conversions"
                      color={CHART_COLORS.conversions}
                      height={300}
                      valueFormatter={fmtNum}
                    />
                  </ChartCard>
                </div>
              </div>
            )}

            {dailySeries.length > 0 && (
              <ChartCard title="Daily Spend & Clicks" subtitle="latest period">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} />
                    <Tooltip content={(p) => <TooltipCard {...(p as Parameters<typeof TooltipCard>[0])} formatter={(v, n) => n === "Spend" ? fmt$(v) : fmtNum(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                    <Legend wrapperStyle={LEGEND_STYLE} />
                    <Bar yAxisId="left" dataKey="spendUsd" name="Spend" fill={CHART_COLORS.googleAds} radius={[6, 6, 0, 0]} />
                    <Bar yAxisId="right" dataKey="clicks" name="Clicks" fill={CHART_COLORS.sessions} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            )}

            {campaignList.length > 0 ? (
              <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-sm font-semibold text-foreground">Campaigns (latest period)</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs" data-testid="table-campaigns">
                    <thead className="sticky top-0 z-20">
                      <tr className="border-b border-border">
                        {["Campaign", "Spend", "Impressions", "Clicks", "CTR", "CPC", "Conv.", "Conv. Rate", "CPL"].map((h, idx) => (
                          <th
                            key={h}
                            className={cn(
                              "text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap bg-muted/95 backdrop-blur-sm sticky top-0",
                              idx === 0 && "left-0 z-30 after:content-[''] after:absolute after:top-0 after:right-0 after:h-full after:w-4 after:pointer-events-none after:shadow-[inset_8px_0_8px_-8px_rgba(0,0,0,0.12)]",
                            )}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {campaignList.map((c, i) => (
                        <tr key={i} className="group border-b border-border last:border-0">
                          <td className="sticky left-0 z-10 bg-card group-hover:bg-muted/20 px-4 py-2.5 font-medium text-foreground max-w-[200px] truncate after:content-[''] after:absolute after:top-0 after:right-0 after:h-full after:w-4 after:pointer-events-none after:shadow-[inset_8px_0_8px_-8px_rgba(0,0,0,0.12)]">{c.name}</td>
                          <td className="px-4 py-2.5 text-foreground whitespace-nowrap tabular-nums group-hover:bg-muted/20">{fmt$(c.spendUsd)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums group-hover:bg-muted/20">{fmtNum(c.impressions)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums group-hover:bg-muted/20">{fmtNum(c.clicks)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums group-hover:bg-muted/20">{fmtPct(c.ctr)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums group-hover:bg-muted/20">{fmt$(c.cpc)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums group-hover:bg-muted/20">{fmtNum(c.conversions)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums group-hover:bg-muted/20">{fmtPct(c.conversionRate)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums group-hover:bg-muted/20">{c.cpl > 0 ? fmt$(c.cpl) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl p-5 shadow-sm">
                <p className="text-sm font-semibold text-foreground mb-3">Campaigns (latest period)</p>
                <div className="h-24 flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
                  No campaign breakdown available for this period.
                </div>
              </div>
            )}

            {latestAds?.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {modeLabel}
                {latestAds.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
