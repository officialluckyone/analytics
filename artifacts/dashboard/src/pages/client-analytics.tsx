import { useState } from "react";
import { useParams, Link } from "wouter";
import { useAuth } from "@clerk/react";
import { useQuery, useQueries } from "@tanstack/react-query";
import {
  getClientAnalytics,
  getGetClientAnalyticsQueryKey,
} from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import type { PlatformError } from "@workspace/api-client-react";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { format, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import type { GA4DataExtended, ChannelData } from "@/lib/extended-types";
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
  CHANNEL_COLORS,
  BarLabel,
} from "@/lib/chart-utils";

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
function fmtPct(n: number) { return n.toFixed(2) + "%"; }

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function KpiCard({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 shadow-sm transition-all hover:shadow-md hover:border-border/80">
      <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{label}</p>
      {loading ? <Skeleton className="h-6 w-20" /> : <p className="text-xl font-bold text-foreground tabular-nums">{value}</p>}
    </div>
  );
}

export default function ClientAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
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
    const url = `/api/clients/${clientId}/analytics?period=custom&startDate=${customStart}&endDate=${customEnd}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json() as Promise<GA4DataExtended>;
  }

  const customQ = useQuery({
    queryKey: ["custom-ga4", clientId, customStart, customEnd],
    queryFn: fetchCustom,
    enabled: isCustom && !!clientId,
    retry: 0,
  });

  const slotResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientAnalyticsQueryKey(clientId, params),
      queryFn: () => getClientAnalytics(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const isLoading = isCustom ? customQ.isLoading : slotResults.some((r) => r.isLoading);

  const latestResult = isCustom ? customQ : slotResults[slotResults.length - 1];
  const isUnconfigured = !isLoading && !!latestResult?.isError && (latestResult.error as ApiError)?.status === 422;
  const isGenericError = !isLoading && !!latestResult?.isError && !isUnconfigured;

  function getSlotGA4(i: number): GA4DataExtended | null {
    const d = slotResults[i]?.data;
    return d && !isPlatformError(d) ? d as GA4DataExtended : null;
  }

  const latestGA4: GA4DataExtended | null = isCustom
    ? (customQ.data && !isPlatformError(customQ.data) ? customQ.data as GA4DataExtended : null)
    : getSlotGA4(slots.length - 1);

  // Aggregate KPIs across all selected slots so the headline numbers reflect
  // the chosen time-range (e.g. "12 Weeks" sums sessions across 12 weeks).
  // Custom mode already returns a single aggregated response.
  const aggGA4 = (() => {
    if (isCustom) return latestGA4;
    const all = slots.map((_, i) => getSlotGA4(i)).filter((x): x is GA4DataExtended => x !== null);
    if (!all.length) return null;
    const sessions = all.reduce((a, g) => a + (g.sessions ?? 0), 0);
    const activeUsers = all.reduce((a, g) => a + (g.activeUsers ?? 0), 0);
    const newUsers = all.some((g) => g.newUsers != null)
      ? all.reduce((a, g) => a + (g.newUsers ?? 0), 0)
      : null;
    const conversions = all.reduce((a, g) => a + (g.conversions ?? 0), 0);
    const conversionRate = sessions > 0 ? (conversions / sessions) * 100 : 0;
    // Weighted bounce-rate by sessions (the closest correct aggregate without
    // raw bounce counts).
    const haveBounce = all.some((g) => g.bounceRate != null);
    const bounceRate = haveBounce && sessions > 0
      ? all.reduce((a, g) => a + ((g.bounceRate ?? 0) * (g.sessions ?? 0)), 0) / sessions
      : null;
    const base = latestGA4 ?? all[all.length - 1];
    return { ...base, sessions, activeUsers, newUsers, conversions, conversionRate, bounceRate } as GA4DataExtended;
  })();

  const trendData = isCustom
    ? (latestGA4 ? [{ label: modeLabel, sessions: latestGA4.sessions, conversions: latestGA4.conversions }] : [])
    : slots.map(({ label }, i) => {
        const ga4 = getSlotGA4(i);
        return { label, sessions: ga4?.sessions ?? null, conversions: ga4?.conversions ?? null };
      });

  const channelData = (() => {
    const rawRows: ChannelData[] = latestGA4?.dailyByChannel ?? [];
    const agg = new Map<string, { sessions: number; conversions: number }>();
    for (const r of rawRows) {
      const e = agg.get(r.channel);
      if (e) { e.sessions += r.sessions; e.conversions += (r.conversions ?? 0); }
      else agg.set(r.channel, { sessions: r.sessions, conversions: r.conversions ?? 0 });
    }
    return Array.from(agg.entries())
      .map(([channel, v]) => ({ channel, sessions: v.sessions, conversions: v.conversions }))
      .sort((a, b) => b.sessions - a.sessions);
  })();

  const dailySeries = latestGA4?.dailySeries ?? [];

  function handleRefresh() {
    if (isCustom) { customQ.refetch(); }
    else { slotResults.forEach((r) => r.refetch()); }
  }

  return (
    <ClientLayout>
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Google Analytics</h1>
            <p className="text-xs text-muted-foreground mt-0.5">GA4 sessions, users &amp; conversions</p>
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
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Skeleton className="h-80 w-full rounded-xl" />
              <Skeleton className="h-80 w-full rounded-xl" />
            </div>
          </div>
        )}

        {isUnconfigured && (
          <div className="bg-card border border-border rounded-xl p-10 flex flex-col items-center text-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
              <WifiOff className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">Google Analytics not connected</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                No GA4 property has been configured for this client. Add the GA4 property ID in Settings to start seeing data here.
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
              <p className="text-sm font-medium">Google Analytics unavailable</p>
              <p className="text-xs text-muted-foreground mt-0.5">{(latestResult?.error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {!isLoading && !isUnconfigured && !isGenericError && !!aggGA4 && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <KpiCard label="Sessions" value={fmtNum(aggGA4.sessions)} />
              <KpiCard label="Users" value={fmtNum(aggGA4.activeUsers)} />
              <KpiCard label="New Users" value={aggGA4.newUsers != null ? fmtNum(aggGA4.newUsers) : "-"} />
              <KpiCard label="Conversions" value={fmtNum(aggGA4.conversions)} />
              <KpiCard label="Conv. Rate" value={fmtPct(aggGA4.conversionRate)} />
              <KpiCard label="Bounce Rate" value={aggGA4.bounceRate != null ? fmtPct(aggGA4.bounceRate) : "-"} />
            </div>

            {trendData.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ChartCard title={`Sessions - ${modeLabel}`}>
                  <TrendBarChart
                    data={trendData}
                    dataKey="sessions"
                    name="Sessions"
                    color={CHART_COLORS.sessions}
                    height={300}
                    valueFormatter={fmtNum}
                  />
                </ChartCard>

                <ChartCard title={`Conversions - ${modeLabel}`}>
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
            )}

            {dailySeries.length > 0 && (
              <ChartCard title="Daily Sessions & Conversions" subtitle="latest period">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} />
                    <Tooltip content={(p) => <TooltipCard {...(p as Parameters<typeof TooltipCard>[0])} formatter={(v) => fmtNum(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                    <Legend wrapperStyle={LEGEND_STYLE} />
                    <Bar yAxisId="left" dataKey="sessions" name="Sessions" fill={CHART_COLORS.sessions} radius={[6, 6, 0, 0]}>
                      {BarLabel({ dataKey: "sessions", formatter: fmtNum })}
                    </Bar>
                    <Bar yAxisId="right" dataKey="keyEvents" name="Conversions" fill={CHART_COLORS.conversions} radius={[6, 6, 0, 0]}>
                      {BarLabel({ dataKey: "keyEvents", formatter: fmtNum })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            )}

            {channelData.length > 0 && (
              <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-sm font-semibold text-foreground">Traffic by Channel (latest period)</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-20">
                      <tr className="border-b border-border">
                        {["Channel", "Sessions", "Conversions"].map((h) => (
                          <th key={h} className="sticky top-0 text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap bg-muted/95 backdrop-blur-sm">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {channelData.map((row, i) => (
                        <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/20">
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle"
                              style={{ background: CHANNEL_COLORS[i % CHANNEL_COLORS.length] }}
                            />
                            {row.channel}
                          </td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums">{fmtNum(row.sessions)}</td>
                          <td className="px-4 py-2.5 text-foreground tabular-nums">{fmtNum(row.conversions)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {latestGA4?.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {modeLabel}
                {latestGA4.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
