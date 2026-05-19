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
  BarChart, Bar, LabelList, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { format, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import type { GA4DataExtended, ChannelData } from "@/lib/extended-types";
import {
  type OverviewMode,
  MODE_CONFIG,
  buildSlots,
  niceMax,
  RotatedTick,
  PeriodSelector,
} from "@/lib/chart-utils";

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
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

const CHANNEL_COLORS = [
  "hsl(217,91%,60%)", "hsl(142,71%,45%)", "hsl(38,92%,50%)",
  "hsl(199,89%,48%)", "hsl(286,65%,52%)", "hsl(0,72%,51%)", "hsl(330,81%,60%)",
];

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
    ? `${customStart} – ${customEnd}`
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
              {[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Skeleton className="h-80 w-full rounded-lg" />
              <Skeleton className="h-80 w-full rounded-lg" />
            </div>
          </div>
        )}

        {isUnconfigured && (
          <div className="bg-card border border-border rounded-xl p-10 flex flex-col items-center text-center gap-4">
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
          <div className="bg-muted border border-border rounded-lg p-5 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">Google Analytics unavailable</p>
              <p className="text-xs text-muted-foreground mt-0.5">{(latestResult?.error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {!isLoading && !isUnconfigured && !isGenericError && !!latestGA4 && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <KpiCard label="Sessions" value={fmtNum(latestGA4.sessions)} />
              <KpiCard label="Users" value={fmtNum(latestGA4.activeUsers)} />
              <KpiCard label="New Users" value={latestGA4.newUsers != null ? fmtNum(latestGA4.newUsers) : "—"} />
              <KpiCard label="Conversions" value={fmtNum(latestGA4.conversions)} />
              <KpiCard label="Conv. Rate" value={fmtPct(latestGA4.conversionRate)} />
              <KpiCard label="Bounce Rate" value={latestGA4.bounceRate != null ? fmtPct(latestGA4.bounceRate) : "—"} />
            </div>

            {trendData.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Sessions — {modeLabel}
                  </p>
                  <ResponsiveContainer width="100%" height={320}>
                    <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.map((d) => d.sessions))]} />
                      <Tooltip formatter={(v: number) => fmtNum(v)} />
                      <Bar dataKey="sessions" name="Sessions" fill="hsl(217,91%,60%)" radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="sessions" position="top"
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
            )}

            {dailySeries.length > 0 && (
              <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Daily Sessions &amp; Conversions (latest period)
                </p>
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={dailySeries} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                    <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis yAxisId="left" tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: number) => fmtNum(v)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar yAxisId="left" dataKey="sessions" name="Sessions" fill="hsl(217,91%,60%)" radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="right" dataKey="keyEvents" name="Conversions" fill="hsl(142,71%,45%)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {channelData.length > 0 && (
              <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-sm font-semibold text-foreground">Traffic by Channel (latest period)</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border">
                        {["Channel", "Sessions", "Conversions"].map((h) => (
                          <th key={h} className="text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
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
                          <td className="px-4 py-2.5 text-foreground">{fmtNum(row.sessions)}</td>
                          <td className="px-4 py-2.5 text-foreground">{fmtNum(row.conversions)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {latestGA4.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {latestGA4.period.label}
                {latestGA4.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
