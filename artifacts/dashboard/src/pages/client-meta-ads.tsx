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
  BarChart, Bar, LabelList, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { format, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import type { MetaAdsDataExtended, MetaDailyPoint } from "@/lib/extended-types";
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

export default function ClientMetaAdsPage() {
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

  function getSlotMeta(i: number): MetaAdsDataExtended | null {
    const d = slotResults[i]?.data;
    return d && !isPlatformError(d) ? d as MetaAdsDataExtended : null;
  }

  const latestMeta: MetaAdsDataExtended | null = isCustom
    ? (customQ.data && !isPlatformError(customQ.data) ? customQ.data as MetaAdsDataExtended : null)
    : getSlotMeta(slots.length - 1);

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
              {[1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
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
              <p className="text-xs text-muted-foreground mt-0.5">{(latestResult?.error as ApiError)?.message}</p>
            </div>
          </div>
        )}

        {!isLoading && !isUnconfigured && !isGenericError && !!latestMeta && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard label="Spend" value={fmt$(latestMeta.spendUsd)} />
              <KpiCard label="Impressions" value={fmtNum(latestMeta.impressions)} />
              <KpiCard label="Reach" value={fmtNum(latestMeta.reach)} />
              <KpiCard label="Clicks" value={fmtNum(latestMeta.clicks)} />
              <KpiCard label="CTR" value={fmtPct(latestMeta.ctr)} />
              <KpiCard label="CPC" value={fmt$(latestMeta.cpc)} />
              <KpiCard label="CPM" value={fmt$(latestMeta.cpm)} />
              {latestMeta.conversions != null && (
                <KpiCard label="Leads" value={fmtNum(latestMeta.conversions)} />
              )}
            </div>

            {/* Trend charts: Spend + Impressions + Reach + Clicks + Conversions */}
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
                        <Bar dataKey="spend" name="Spend" fill="hsl(199,89%,48%)" radius={[3, 3, 0, 0]}>
                          <LabelList dataKey="spend" position="top"
                            style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                            formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmt$(v) : ""} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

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
                        <Bar dataKey="impressions" name="Impressions" fill="hsl(286,65%,52%)" radius={[3, 3, 0, 0]}>
                          <LabelList dataKey="impressions" position="top"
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
                      Reach — {modeLabel}
                    </p>
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                        <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.map((d) => d.reach))]} />
                        <Tooltip formatter={(v: number) => fmtNum(v)} />
                        <Bar dataKey="reach" name="Reach" fill="hsl(38,92%,50%)" radius={[3, 3, 0, 0]}>
                          <LabelList dataKey="reach" position="top"
                            style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                            formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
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

                <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Leads / Conversions — {modeLabel}
                  </p>
                  <ResponsiveContainer width="100%" height={320}>
                    <BarChart data={trendData} margin={{ top: 20, right: 4, left: -20, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick as never} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(trendData.map((d) => d.conversions))]} />
                      <Tooltip formatter={(v: number) => fmtNum(v)} />
                      <Bar dataKey="conversions" name="Leads" fill="hsl(142,71%,45%)" radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="conversions" position="top"
                          style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }}
                          formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Daily detail charts (latest period) */}
            {dailySeries.length > 0 && (
              <div className="space-y-4">
                <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Daily Spend &amp; Impressions (latest period)
                  </p>
                  <ResponsiveContainer width="100%" height={260}>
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

                <div className="bg-card border border-border rounded-xl p-5 shadow-sm transition-all hover:shadow-md hover:border-border/80">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Daily Clicks &amp; Leads (latest period)
                  </p>
                  <ResponsiveContainer width="100%" height={220}>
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

            {latestMeta.period && (
              <p className="text-xs text-muted-foreground text-right">
                Period: {latestMeta.period.label}
                {latestMeta.cached && " · Cached"}
              </p>
            )}
          </div>
        )}
      </div>
    </ClientLayout>
  );
}
