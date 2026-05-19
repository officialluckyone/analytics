import { useState } from "react";
import { useParams, Link } from "wouter";
import { useQueries } from "@tanstack/react-query";
import {
  getClientAnalytics,
  getClientWebforms,
  getGetClientAnalyticsQueryKey,
  getGetClientWebformsQueryKey,
} from "@workspace/api-client-react";
import type { GA4Data, PlatformError, SheetsData, ConversionByEvent } from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Cell,
} from "recharts";
import { addWeeks, addMonths, startOfWeek, format } from "date-fns";
import { cn } from "@/lib/utils";
import type { GA4DataExtended } from "@/lib/extended-types";

type PeriodMode = "weekly" | "monthly";

const CHART_COUNT = 8;

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }

function buildSlots(mode: PeriodMode, count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    if (mode === "weekly") {
      const ws = startOfWeek(addWeeks(now, -(count - 1 - i)), { weekStartsOn: 1 });
      return { params: { period: "weekly" as const, date: format(ws, "yyyy-MM-dd") }, label: format(ws, "d MMM") };
    }
    const m = addMonths(now, -(count - 1 - i));
    return { params: { period: "monthly" as const, month: format(m, "yyyy-MM") }, label: format(m, "MMM yy") };
  });
}

function KpiCard({ label, value, sub, loading }: { label: string; value: string; sub?: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-lg p-4">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">{label}</p>
      {loading ? <Skeleton className="h-7 w-24" /> : <p className="text-2xl font-bold text-foreground">{value}</p>}
      {sub && !loading && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

const COLORS = ["hsl(217,91%,60%)", "hsl(142,71%,45%)", "hsl(38,92%,50%)", "hsl(199,89%,48%)", "hsl(286,65%,52%)"];

export default function ClientConversions() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const [mode, setMode] = useState<PeriodMode>("weekly");

  const slots = buildSlots(mode, CHART_COUNT);

  const ga4Results = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientAnalyticsQueryKey(clientId, params),
      queryFn: () => getClientAnalytics(clientId, params),
      enabled: !!clientId, retry: 0,
    })),
  });

  const webformsResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientWebformsQueryKey(clientId, params),
      queryFn: () => getClientWebforms(clientId, params),
      enabled: !!clientId, retry: 0,
    })),
  });

  const isLoading = ga4Results.some((r) => r.isLoading);

  const getGA4 = (i: number): GA4DataExtended | null => {
    const d = ga4Results[i].data;
    return d && !isPlatformError(d) ? d as GA4DataExtended : null;
  };
  const getWebforms = (i: number): SheetsData | null => {
    const d = webformsResults[i].data;
    return d && !isPlatformError(d) ? d as SheetsData : null;
  };

  const latestGA4 = getGA4(slots.length - 1) as GA4DataExtended | null;
  const latestWebforms = getWebforms(slots.length - 1);

  const latestGA4Result = ga4Results[slots.length - 1];
  const isGA4NotConfigured = !isLoading && latestGA4Result?.isError && (latestGA4Result.error as ApiError)?.status === 422;
  const latestWebformsResult = webformsResults[slots.length - 1];
  const isWebformsNotConfigured = !isLoading && latestWebformsResult?.isError && (latestWebformsResult.error as ApiError)?.status === 422;

  const totalConversions = latestGA4?.conversions ?? 0;
  const phoneCallCount = latestGA4?.phoneCalls ??
    (latestGA4?.conversionsByEvent ?? []).find((e) => e.eventName === "phone_call_click")?.count ?? 0;
  const webformCount = latestWebforms?.total ?? 0;

  const formBreakdown: { name: string; value: number; fill: string }[] = (() => {
    if (!latestWebforms?.submissions?.length) return [];
    const counts: Record<string, number> = {};
    for (const s of latestWebforms.submissions) {
      counts[s.formName] = (counts[s.formName] ?? 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], i) => ({ name, value: count, fill: COLORS[i % COLORS.length] }));
  })();

  const channelBreakdown: { name: string; value: number; fill: string }[] = (() => {
    const channels = latestGA4?.dailyByChannel;
    if (!channels?.length) return [];
    const agg = new Map<string, number>();
    for (const c of channels) {
      agg.set(c.channel, (agg.get(c.channel) ?? 0) + (c.conversions ?? 0));
    }
    return Array.from(agg.entries())
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([name, value], i) => ({ name, value, fill: COLORS[i % COLORS.length] }));
  })();

  const trendData = slots.map(({ label }, i) => {
    const ga4 = getGA4(i);
    const wf = getWebforms(i);
    return {
      label,
      conversions: ga4?.conversions ?? null,
      webforms: wf?.total ?? null,
      phoneCalls: ga4?.phoneCalls ?? null,
    };
  });

  const eventBreakdown: ConversionByEvent[] = latestGA4?.conversionsByEvent ?? [];
  const eventBarData = eventBreakdown.map((e, i) => ({ name: e.label || e.eventName, value: e.count, fill: COLORS[i % COLORS.length] }));

  return (
    <ClientLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Conversions</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Lead sources and conversion tracking</p>
          </div>
          <div className="flex items-center rounded-md border border-border overflow-hidden bg-background">
            {(["weekly", "monthly"] as PeriodMode[]).map((m) => (
              <button key={m} onClick={() => setMode(m)}
                className={cn("px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0 capitalize",
                  mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                {m === "weekly" ? "Weekly" : "Monthly"}
              </button>
            ))}
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
          <KpiCard label="Total Conversions" value={isLoading ? "—" : fmtNum(totalConversions)} sub="GA4 key events" loading={isLoading} />
          <KpiCard label="Phone Calls" value={isLoading ? "—" : fmtNum(phoneCallCount)} sub="click_to_call events" loading={isLoading} />
          <KpiCard label="Webform Submissions" value={isLoading ? "—" : fmtNum(webformCount)} sub="From Google Sheets" loading={isLoading} />
        </div>

        {(isGA4NotConfigured || isWebformsNotConfigured) && (
          <div className="space-y-2 mb-5">
            {isGA4NotConfigured && (
              <div className="bg-card border border-border rounded-lg p-4 flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                  <WifiOff className="w-4 h-4 text-muted-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">GA4 not connected</p>
                  <p className="text-xs text-muted-foreground">Conversion and traffic data requires a GA4 property ID.</p>
                </div>
                <Link href={`/clients/${clientId}/settings`}>
                  <Button size="sm" variant="outline" className="shrink-0">Go to Settings</Button>
                </Link>
              </div>
            )}
            {isWebformsNotConfigured && (
              <div className="bg-card border border-border rounded-lg p-4 flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                  <WifiOff className="w-4 h-4 text-muted-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">Webforms not connected</p>
                  <p className="text-xs text-muted-foreground">Webform submission data requires a Google Sheet ID.</p>
                </div>
                <Link href={`/clients/${clientId}/settings`}>
                  <Button size="sm" variant="outline" className="shrink-0">Go to Settings</Button>
                </Link>
              </div>
            )}
          </div>
        )}

        <div className="space-y-5">
          {/* Conversion volume over time */}
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
              Conversion Volume Over Time
            </p>
            {isLoading ? (
              <Skeleton className="h-52 w-full rounded-md" />
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={trendData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="conversions" name="GA4 Conversions" fill={COLORS[0]} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="webforms" name="Webforms" fill={COLORS[1]} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="phoneCalls" name="Phone Calls" fill={COLORS[2]} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Lead source: conversions by channel */}
          {channelBreakdown.length > 0 && (
            <div className="bg-card border border-border rounded-lg p-5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                Conversions by Lead Source (Channel)
              </p>
              <ResponsiveContainer width="100%" height={Math.max(180, channelBreakdown.length * 36)}>
                <BarChart data={channelBreakdown} layout="vertical" margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={140} />
                  <Tooltip />
                  <Bar dataKey="value" name="Key Events" radius={[0, 3, 3, 0]}>
                    {channelBreakdown.map((e, i) => (
                      <Cell key={i} fill={e.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Webform-name breakdown */}
          {formBreakdown.length > 0 && (
            <div className="bg-card border border-border rounded-lg p-5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                Webform Submissions by Form
              </p>
              <ResponsiveContainer width="100%" height={Math.max(160, formBreakdown.length * 36)}>
                <BarChart data={formBreakdown} layout="vertical" margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={140} />
                  <Tooltip />
                  <Bar dataKey="value" name="Submissions" radius={[0, 3, 3, 0]}>
                    {formBreakdown.map((e, i) => (
                      <Cell key={i} fill={e.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Phone calls trend chart */}
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
              Phone Calls Over Time
            </p>
            {isLoading ? (
              <Skeleton className="h-52 w-full rounded-md" />
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={trendData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="phoneCalls" name="Phone Calls" fill={COLORS[2]} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Period summary table */}
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border">
              <p className="text-sm font-semibold">Conversions by Period</p>
            </div>
            {isLoading ? (
              <div className="p-4">
                <Skeleton className="h-32 w-full rounded-md" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-muted/50 border-b border-border">
                      <th className="text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">Source</th>
                      {slots.map(({ label }, i) => (
                        <th key={i} className="text-right px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-border hover:bg-muted/20">
                      <td className="px-4 py-2 font-medium text-foreground">GA4 Conversions</td>
                      {trendData.map(({ conversions }, i) => (
                        <td key={i} className="px-4 py-2 text-right text-muted-foreground tabular-nums">
                          {conversions !== null ? fmtNum(conversions) : "—"}
                        </td>
                      ))}
                    </tr>
                    <tr className="border-b border-border hover:bg-muted/20">
                      <td className="px-4 py-2 font-medium text-foreground">Phone Calls</td>
                      {trendData.map(({ phoneCalls }, i) => (
                        <td key={i} className="px-4 py-2 text-right text-muted-foreground tabular-nums">
                          {phoneCalls !== null ? fmtNum(phoneCalls) : "—"}
                        </td>
                      ))}
                    </tr>
                    <tr className="border-b border-border last:border-0 hover:bg-muted/20">
                      <td className="px-4 py-2 font-medium text-foreground">Webform Submissions</td>
                      {trendData.map(({ webforms }, i) => (
                        <td key={i} className="px-4 py-2 text-right text-muted-foreground tabular-nums">
                          {webforms !== null ? fmtNum(webforms) : "—"}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Conversions by event type */}
          {eventBarData.length > 0 && (
            <div className="bg-card border border-border rounded-lg p-5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                Conversions by Event
              </p>
              <ResponsiveContainer width="100%" height={Math.max(160, eventBarData.length * 36)}>
                <BarChart data={eventBarData} layout="vertical" margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={140} />
                  <Tooltip />
                  <Bar dataKey="value" name="Count" radius={[0, 3, 3, 0]}>
                    {eventBarData.map((e, i) => (
                      <Cell key={i} fill={e.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Webform submissions table */}
          {latestWebforms && latestWebforms.submissions.length > 0 && (
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                <p className="text-sm font-semibold">Recent Webform Submissions</p>
                <p className="text-xs text-muted-foreground">{fmtNum(latestWebforms.total)} total</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-muted/50 border-b border-border">
                      {["Date", "Form", "Name", "Email", "Phone"].map((h) => (
                        <th key={h} className="text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {latestWebforms.submissions.slice(0, 10).map((s, i) => (
                      <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/20">
                        <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{s.date}</td>
                        <td className="px-4 py-2 font-medium text-foreground">{s.formName}</td>
                        <td className="px-4 py-2">{s.contactName}</td>
                        <td className="px-4 py-2">{s.email}</td>
                        <td className="px-4 py-2">{s.phone}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {latestWebforms.submissions.length > 10 && (
                <div className="px-4 py-2 border-t border-border">
                  <p className="text-xs text-muted-foreground">Showing 10 of {fmtNum(latestWebforms.total)} submissions</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </ClientLayout>
  );
}
