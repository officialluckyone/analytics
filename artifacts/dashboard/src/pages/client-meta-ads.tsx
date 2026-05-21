import { useState } from "react";
import { useParams, Link } from "wouter";
import { useAuth } from "@clerk/react";
import { useQuery, useQueries } from "@tanstack/react-query";
import {
  getClientMetaAds,
  getGetClientMetaAdsQueryKey,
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
import type { MetaAdsDataExtended, MetaDailyPoint } from "@/lib/extended-types";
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

export default function ClientMetaAdsPage() {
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
    ? `${customStart} - ${customEnd}`
    : MODE_CONFIG[mode as Exclude<OverviewMode, "custom">].label;

  async function fetchCustom() {
    const token = await getToken();
    const url = `/api/clients/${clientId}/meta-ads?period=custom&startDate=${customStart}&endDate=${customEnd}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json() as Promise<MetaAdsDataExtended>;
  }

  const customQ = useQuery({
    queryKey: ["custom-meta", clientId, customStart, customEnd],
    queryFn: fetchCustom,
    enabled: isCustom && !!clientId,
    retry: 0,
  });

  const slotResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientMetaAdsQueryKey(clientId, params),
      queryFn: () => getClientMetaAds(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const isLoading = isCustom ? customQ.isLoading : slotResults.some((r) => r.isLoading);

  const latestResult = isCustom ? customQ : slotResults[slotResults.length - 1];
  const isUnconfigured = !isLoading && !!latestResult?.isError && (latestResult.error as ApiError)?.status === 422;
  const isGenericError = !isLoading && !!latestResult?.isError && !isUnconfigured;
  const isNotTrackedView = !isLoading && !latestResult?.isError && isNotTracked(latestResult?.data);

  function getSlotMeta(i: number): MetaAdsDataExtended | null {
    const d = slotResults[i]?.data;
    return d && !isPlatformError(d) ? d as MetaAdsDataExtended : null;
  }

  const latestMeta: MetaAdsDataExtended | null = isCustom
    ? (customQ.data && !isPlatformError(customQ.data) ? customQ.data as MetaAdsDataExtended : null)
    : getSlotMeta(slots.length - 1);

  // Aggregate KPIs across slots so the headline numbers match the active
  // time-range (e.g. summed spend for "12 Weeks"). Rates are recomputed.
  const aggMeta = (() => {
    if (isCustom) return latestMeta;
    const all = slots.map((_, i) => getSlotMeta(i)).filter((x): x is MetaAdsDataExtended => x !== null);
    if (!all.length) return null;
    const spendUsd = all.reduce((a, m) => a + (m.spendUsd ?? 0), 0);
    const impressions = all.reduce((a, m) => a + (m.impressions ?? 0), 0);
    // Reach isn't strictly additive (a person reached in multiple weeks gets
    // counted multiple times) but the platform itself returns a single
    // reach per period; summing matches what the period-table already does.
    const reach = all.reduce((a, m) => a + (m.reach ?? 0), 0);
    const clicks = all.reduce((a, m) => a + (m.clicks ?? 0), 0);
    const haveConv = all.some((m) => m.conversions != null);
    const conversions = haveConv ? all.reduce((a, m) => a + (m.conversions ?? 0), 0) : null;
    const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
    const cpc = clicks > 0 ? spendUsd / clicks : 0;
    const cpm = impressions > 0 ? (spendUsd / impressions) * 1000 : 0;
    const base = latestMeta ?? all[all.length - 1];
    return {
      ...base, spendUsd, impressions, reach, clicks, conversions,
      ctr, cpc, cpm,
    } as MetaAdsDataExtended;
  })();

  const trendData = isCustom
    ? (latestMeta ? [{
        label: modeLabel,
        spend: latestMeta.spendUsd,
        impressions: latestMeta.impressions,
        reach: latestMeta.reach,
        clicks: latestMeta.clicks,
        conversions: latestMeta.conversions ?? null,
      }] : [])
    : slots.map(({ label }, i) => {
        const meta = getSlotMeta(i);
        return {
          label,
          spend: meta?.spendUsd ?? null,
          impressions: meta?.impressions ?? null,
          reach: meta?.reach ?? null,
          clicks: meta?.clicks ?? null,
          conversions: meta?.conversions ?? null,
        };
      });

  const dailySeries: MetaDailyPoint[] = latestMeta?.dailySeries ?? [];

  function handleRefresh() {
    if (isCustom) { customQ.refetch(); }
    else { slotResults.forEach((r) => r.refetch()); }
  }

  return (
    <ClientLayout>
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Meta Ads</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Facebook &amp; Instagram ad performance</p>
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
              {[1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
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

        {isNotTrackedView && (
          <div className="bg-card border border-border rounded-xl p-10 flex flex-col items-center text-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
              <WifiOff className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">Meta Ads not tracked</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                This client doesn't run Meta Ads. Turn on tracking in Settings if that changes.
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
              <p className="text-sm font-medium">Meta Ads unavailable</p>
              <p className="text-xs text-muted-foreground mt-0.5">{(latestResult?.error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {!isLoading && !isUnconfigured && !isGenericError && !isNotTrackedView && !!aggMeta && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard label="Spend" value={fmt$(aggMeta.spendUsd)} />
              <KpiCard label="Impressions" value={fmtNum(aggMeta.impressions)} />
              <KpiCard label="Reach" value={fmtNum(aggMeta.reach)} />
              <KpiCard label="Clicks" value={fmtNum(aggMeta.clicks)} />
              <KpiCard label="CTR" value={fmtPct(aggMeta.ctr)} />
              <KpiCard label="CPC" value={fmt$(aggMeta.cpc)} />
              <KpiCard label="CPM" value={fmt$(aggMeta.cpm)} />
              {aggMeta.conversions != null && (
                <KpiCard label="Leads" value={fmtNum(aggMeta.conversions)} />
              )}
            </div>

            {trendData.length > 0 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ChartCard title={`Ad Spend (${currencySymbol(currency).trim()}) - ${modeLabel}`}>
                    <TrendBarChart
                      data={trendData}
                      dataKey="spend"
                      name="Spend"
                      color={CHART_COLORS.metaAds}
                      height={300}
                      valueFormatter={fmt$}
                    />
                  </ChartCard>

                  <ChartCard title={`Impressions - ${modeLabel}`}>
                    <TrendBarChart
                      data={trendData}
                      dataKey="impressions"
                      name="Impressions"
                      color={CHART_COLORS.cpl}
                      height={300}
                      valueFormatter={fmtNum}
                    />
                  </ChartCard>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ChartCard title={`Reach - ${modeLabel}`}>
                    <TrendBarChart
                      data={trendData}
                      dataKey="reach"
                      name="Reach"
                      color={CHART_COLORS.googleAds}
                      height={300}
                      valueFormatter={fmtNum}
                    />
                  </ChartCard>

                  <ChartCard title={`Clicks - ${modeLabel}`}>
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

                <ChartCard title={`Leads / Conversions - ${modeLabel}`}>
                  <TrendBarChart
                    data={trendData}
                    dataKey="conversions"
                    name="Leads"
                    color={CHART_COLORS.conversions}
                    height={300}
                    valueFormatter={fmtNum}
                  />
                </ChartCard>
              </div>
            )}

            {dailySeries.length > 0 && (
              <div className="space-y-4">
                <ChartCard title="Daily Spend & Impressions" subtitle="latest period">
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} tickFormatter={(v: string) => v.slice(5)} />
                      <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} />
                      <Tooltip content={(p) => <TooltipCard {...(p as Parameters<typeof TooltipCard>[0])} formatter={(v, n) => n === "Spend" ? fmt$(v) : fmtNum(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                      <Legend wrapperStyle={LEGEND_STYLE} />
                      <Bar yAxisId="left" dataKey="spendUsd" name="Spend" fill={CHART_COLORS.metaAds} radius={[6, 6, 0, 0]} />
                      <Bar yAxisId="right" dataKey="impressions" name="Impressions" fill={CHART_COLORS.cpl} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>

                <ChartCard title="Daily Clicks & Leads" subtitle="latest period">
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} tickFormatter={(v: string) => v.slice(5)} />
                      <YAxis tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} />
                      <Tooltip content={(p) => <TooltipCard {...(p as Parameters<typeof TooltipCard>[0])} formatter={(v) => fmtNum(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                      <Legend wrapperStyle={LEGEND_STYLE} />
                      <Bar dataKey="clicks" name="Clicks" fill={CHART_COLORS.sessions} radius={[6, 6, 0, 0]} />
                      <Bar dataKey="conversions" name="Leads" fill={CHART_COLORS.conversions} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              </div>
            )}

            {latestMeta?.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {modeLabel}
                {latestMeta.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
