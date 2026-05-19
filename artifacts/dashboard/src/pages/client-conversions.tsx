import { useState } from "react";
import { useParams, Link } from "wouter";
import { useAuth } from "@clerk/react";
import { useQuery, useQueries } from "@tanstack/react-query";
import {
  getClientAnalytics,
  getClientWebforms,
  getGetClientAnalyticsQueryKey,
  getGetClientWebformsQueryKey,
} from "@workspace/api-client-react";
import type { PlatformError, SheetsData, ConversionByEvent } from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { RefreshCw, WifiOff } from "lucide-react";
import {
  BarChart, Bar, LabelList, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Cell,
} from "recharts";
import { format, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import type { GA4DataExtended } from "@/lib/extended-types";
import {
  type OverviewMode,
  MODE_CONFIG,
  buildSlots,
  niceMax,
  RotatedTick,
  PeriodSelector,
} from "@/lib/chart-utils";

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }

function KpiCard({ label, value, sub, loading }: { label: string; value: string; sub?: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 shadow-sm transition-all hover:shadow-md hover:border-border/80">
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
  const { getToken } = useAuth();
  const [mode, setMode] = useState<OverviewMode>("12w");
  const [customStart, setCustomStart] = useState(() => format(subDays(new Date(), 29), "yyyy-MM-dd"));
  const [customEnd, setCustomEnd] = useState(() => format(new Date(), "yyyy-MM-dd"));

  const isCustom = mode === "custom";
  const slots = isCustom ? [] : buildSlots(mode as Exclude<OverviewMode, "custom">);
  const modeLabel = isCustom
    ? `${customStart} – ${customEnd}`
    : MODE_CONFIG[mode as Exclude<OverviewMode, "custom">].label;

  async function fetchCustom(endpoint: string) {
    const token = await getToken();
    const url = `/api/clients/${clientId}/${endpoint}?period=custom&startDate=${customStart}&endDate=${customEnd}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json();
  }

  const customGA4 = useQuery({
    queryKey: ["custom-conv-ga4", clientId, customStart, customEnd],
    queryFn: () => fetchCustom("analytics"),
    enabled: isCustom && !!clientId,
    retry: 0,
  });

  const customWebforms = useQuery({
    queryKey: ["custom-conv-wf", clientId, customStart, customEnd],
    queryFn: () => fetchCustom("webforms"),
    enabled: isCustom && !!clientId,
    retry: 0,
  });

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

  const isLoading = isCustom
    ? (customGA4.isLoading || customWebforms.isLoading)
    : ga4Results.some((r) => r.isLoading) || webformsResults.some((r) => r.isLoading);

  const getGA4 = (i: number): GA4DataExtended | null => {
    const d = ga4Results[i]?.data;
    return d && !isPlatformError(d) ? d as GA4DataExtended : null;
  };
  const getWebforms = (i: number): SheetsData | null => {
    const d = webformsResults[i]?.data;
    return d && !isPlatformError(d) ? d as SheetsData : null;
  };

  const latestGA4: GA4DataExtended | null = isCustom
    ? (customGA4.data && !isPlatformError(customGA4.data) ? customGA4.data as GA4DataExtended : null)
    : getGA4(slots.length - 1);

  const latestWebforms: SheetsData | null = isCustom
    ? (customWebforms.data && !isPlatformError(customWebforms.data) ? customWebforms.data as SheetsData : null)
    : getWebforms(slots.length - 1);

  const latestGA4Result = isCustom ? customGA4 : ga4Results[slots.length - 1];
  const latestWebformsResult = isCustom ? customWebforms : webformsResults[slots.length - 1];
  const isGA4NotConfigured = !isLoading && !!latestGA4Result?.isError && (latestGA4Result.error as ApiError)?.status === 422;
  const isWebformsNotConfigured = !isLoading && !!latestWebformsResult?.isError && (latestWebformsResult.error as ApiError)?.status === 422;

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

  const trendData = isCustom
    ? [{
        label: modeLabel,
        conversions: latestGA4?.conversions ?? null,
        webforms: latestWebforms?.total ?? null,
        phoneCalls: latestGA4?.phoneCalls ?? null,
      }]
    : slots.map(({ label }, i) => {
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

  function handleRefresh() {
    if (isCustom) { customGA4.refetch(); customWebforms.refetch(); }
    else { ga4Results.forEach((r) => r.refetch()); webformsResults.forEach((r) => r.refetch()); }
  }

  return (
    <ClientLayout>
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Conversions</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Lead sources and conversion tracking</p>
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

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
          <KpiCard label="Total Conversions" value={isLoading ? "—" : fmtNum(totalConversions)} sub="GA4 key events" loading={isLoading} />
          <KpiCard label="Phone Calls" value={isLoading ? "—" : fmtNum(phoneCallCount)} sub="click_to_call events" loading={isLoading} />
          <KpiCard label="Webform Submissions" value={isLoading ? "—" : fmtNum(webformCount)} sub="From Google Sheets" loading={isLoading} />
        </div>

        {(isGA4NotConfigured || isWebformsNotConfigured) && (
          <div className="space-y-2 mb-5">
            {isGA4NotConfigured && (
              <div className="bg-card border border-border rounded-xl p-4 shadow-sm transition-all hover:shadow-md hover:border-border/80 flex items-center gap-3">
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
              <div className="bg-card border border-border rounded-xl p-4 shadow-sm transition-all hover:shadow-md hover:border-border/80 flex items-center gap-3">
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
          <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
              Conversion Volume Over Time — {modeLabel}
            </p>
            {isLoading ? (
              <Skeleton className="h-80 w-full rounded-md" />
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                  <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                  <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.flatMap((d) => [d.conversions, d.webforms, d.phoneCalls]))]} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="conversions" name="GA4 Conversions" fill={COLORS[0]} radius={[3, 3, 0, 0]}>
                    <LabelList dataKey="conversions" position="top"
                      style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                      formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                  </Bar>
                  <Bar dataKey="webforms" name="Webforms" fill={COLORS[1]} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="phoneCalls" name="Phone Calls" fill={COLORS[2]} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Lead source: conversions by channel */}
          {channelBreakdown.length > 0 && (
            <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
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
            <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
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
          <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
              Phone Calls Over Time — {modeLabel}
            </p>
            {isLoading ? (
              <Skeleton className="h-80 w-full rounded-md" />
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                  <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} domain={[0, niceMax(trendData.map((d) => d.phoneCalls))]} />
                  <Tooltip />
                  <Bar dataKey="phoneCalls" name="Phone Calls" fill={COLORS[2]} radius={[3, 3, 0, 0]}>
                    <LabelList dataKey="phoneCalls" position="top"
                      style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                      formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Period summary table */}
          <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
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
                      {trendData.map(({ label }, i) => (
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
            <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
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
            <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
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
