import { useState } from "react";
import { useParams, Link } from "wouter";
import {
  useGetClientAnalytics,
  getGetClientAnalyticsQueryKey,
} from "@workspace/api-client-react";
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
import type { GA4DataExtended, DailySeriesPoint, ChannelData } from "@/lib/extended-types";

type PeriodMode = "weekly" | "monthly";

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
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

const CHANNEL_COLORS = [
  "hsl(217,91%,60%)", "hsl(142,71%,45%)", "hsl(38,92%,50%)",
  "hsl(199,89%,48%)", "hsl(286,65%,52%)", "hsl(0,72%,51%)", "hsl(330,81%,60%)",
];

export default function ClientAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const [mode, setMode] = useState<PeriodMode>("weekly");

  const params = getParams(mode);
  const { data, isLoading, isError, error, refetch } = useGetClientAnalytics(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientAnalyticsQueryKey(clientId, params) },
  });

  const ga4 = !isError ? data as GA4DataExtended | undefined : undefined;
  const isUnconfigured = isError && (error as ApiError)?.status === 422;
  const isGenericError = isError && !isUnconfigured;

  const dailySeries: DailySeriesPoint[] = ga4?.dailySeries ?? [];
  const channelData = (() => {
    const rawRows: ChannelData[] = ga4?.dailyByChannel ?? [];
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

  return (
    <ClientLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Google Analytics</h1>
            <p className="text-xs text-muted-foreground mt-0.5">GA4 sessions, users &amp; conversions</p>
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
              {[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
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
              <p className="text-xs text-muted-foreground mt-0.5">{(error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {ga4 && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <KpiCard label="Sessions" value={fmtNum(ga4.sessions)} loading={isLoading} />
              <KpiCard label="Users" value={fmtNum(ga4.activeUsers)} loading={isLoading} />
              <KpiCard label="New Users" value={ga4.newUsers != null ? fmtNum(ga4.newUsers) : "—"} loading={isLoading} />
              <KpiCard label="Conversions" value={fmtNum(ga4.conversions)} loading={isLoading} />
              <KpiCard label="Conv. Rate" value={fmtPct(ga4.conversionRate)} loading={isLoading} />
              <KpiCard label="Bounce Rate" value={ga4.bounceRate != null ? fmtPct(ga4.bounceRate) : "—"} loading={isLoading} />
            </div>

            {dailySeries.length > 0 && (
              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Daily Sessions &amp; Conversions
                </p>
                <ResponsiveContainer width="100%" height={220}>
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
              <div className="bg-card border border-border rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-sm font-semibold text-foreground">Traffic by Channel</p>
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

            {ga4.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {ga4.period.label}
                {ga4.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
