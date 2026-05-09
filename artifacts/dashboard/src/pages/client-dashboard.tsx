import { useState } from "react";
import { useParams, Link } from "wouter";
import {
  useGetClient,
  useGetClientSummary,
  useGetClientAnalytics,
  useGetClientGoogleAds,
  useGetClientMetaAds,
  useGetClientWebforms,
  getGetClientQueryKey,
  getGetClientSummaryQueryKey,
  getGetClientAnalyticsQueryKey,
  getGetClientGoogleAdsQueryKey,
  getGetClientMetaAdsQueryKey,
  getGetClientWebformsQueryKey,
} from "@workspace/api-client-react";
import type {
  GA4Data,
  GoogleAdsData,
  MetaAdsData,
  SheetsData,
  PlatformError,
  SummaryData,
} from "@workspace/api-client-react";
import { AppLayout } from "@/components/layout";
import { PeriodSelector } from "@/components/period-selector";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Settings, AlertTriangle, RefreshCw, ExternalLink, ChevronLeft, ChevronRight, Download, ChevronDown, FileText } from "lucide-react";
import { buildCsvExport, downloadCsv, buildExportFilename, buildPdfExport, downloadPdf, buildPdfExportFilename } from "@/lib/export";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
  Cell,
  PieChart,
  Pie,
  Legend,
} from "recharts";
import { getDefaultPeriod, getPeriodParams, getPeriodLabel, type PeriodState } from "@/lib/period";
import { GA4TrendChart, GoogleAdsTrendChart, MetaAdsTrendChart, CombinedTrendsSection } from "@/components/trend-charts";
import { queryClient as qc } from "@/lib/queryClient";

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function fmt$(n: number) {
  return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPct(n: number) {
  return n.toFixed(2) + "%";
}

function fmtNum(n: number) {
  return n.toLocaleString("en-AU");
}

const CHART_COLORS = ["hsl(217,91%,60%)", "hsl(199,89%,48%)", "hsl(142,71%,45%)", "hsl(38,92%,50%)", "hsl(286,65%,52%)"];

function MetricCard({
  label,
  value,
  sub,
  loading,
}: {
  label: string;
  value: string;
  sub?: string;
  loading?: boolean;
}) {
  return (
    <div className="bg-card border border-border rounded-lg p-4" data-testid={`metric-${label.toLowerCase().replace(/[\s/]+/g, "-")}`}>
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">{label}</p>
      {loading ? (
        <Skeleton className="h-7 w-24 mb-1" />
      ) : (
        <p className="text-2xl font-bold text-foreground leading-tight">{value}</p>
      )}
      {sub && !loading && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

function PlatformErrorCard({
  data,
  onRetry,
  clientId,
}: {
  data: PlatformError;
  onRetry?: () => void;
  clientId: number;
}) {
  const msgLower = data.message.toLowerCase();
  const isNotConfigured =
    msgLower.includes("not configured") ||
    msgLower.includes("no credentials") ||
    msgLower.includes("missing");
  const isTokenError =
    msgLower.includes("invalid") && msgLower.includes("token");
  const showSettingsLink = isNotConfigured || isTokenError;
  const settingsLabel = isTokenError ? "Update credentials \u2192" : "Configure credentials \u2192";
  return (
    <div className="bg-muted border border-border rounded-lg p-4 flex items-start gap-3">
      <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground">{data.platform}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{data.message}</p>
        {showSettingsLink && (
          <Link href={`/clients/${clientId}/settings`}>
            <Button variant="link" size="sm" className="h-auto p-0 mt-1 text-xs text-primary">
              {settingsLabel}
            </Button>
          </Link>
        )}
      </div>
      {onRetry && !showSettingsLink && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs shrink-0"
          onClick={onRetry}
          data-testid="button-retry"
        >
          <RefreshCw className="w-3 h-3 mr-1" />
          Retry
        </Button>
      )}
    </div>
  );
}

function SummaryStrip({
  summary,
  loading,
  error,
  onRetry,
  clientId,
}: {
  summary?: SummaryData;
  loading: boolean;
  error?: Error | null;
  onRetry?: () => void;
  clientId: number;
}) {
  const webformCount =
    summary && !isPlatformError(summary.webforms)
      ? (summary.webforms as SheetsData).total
      : 0;
  const formEventsCount =
    summary && !isPlatformError(summary.ga4)
      ? (summary.ga4 as GA4Data).conversionsByEvent
          .filter((e) =>
            e.eventName.toLowerCase().includes("form") ||
            e.eventName.toLowerCase().includes("lead") ||
            e.eventName.toLowerCase().includes("submit")
          )
          .reduce((acc, e) => acc + e.count, 0)
      : 0;
  const phoneEventsCount =
    summary && !isPlatformError(summary.ga4)
      ? (summary.ga4 as GA4Data).conversionsByEvent
          .filter((e) =>
            e.eventName.toLowerCase().includes("phone") ||
            e.eventName.toLowerCase().includes("call") ||
            e.eventName.toLowerCase().includes("click_to_call")
          )
          .reduce((acc, e) => acc + e.count, 0)
      : 0;

  if (error && !loading) {
    return (
      <div className="bg-muted border border-border rounded-lg p-4 flex items-start gap-3 mb-6" data-testid="summary-error">
        <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">Summary unavailable</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Could not load the summary metrics. Check that all platform credentials are configured.
          </p>
        </div>
        {onRetry && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs shrink-0" onClick={onRetry} data-testid="summary-retry">
            <RefreshCw className="w-3 h-3 mr-1" />
            Retry
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 mb-6">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <MetricCard
          label="Traffic"
          value={loading ? "—" : fmtNum(summary?.totalTraffic ?? 0)}
          sub="GA4 sessions"
          loading={loading}
        />
        <MetricCard
          label="Conversions"
          value={loading ? "—" : fmtNum(summary?.totalConversions ?? 0)}
          sub="Leads + form fills"
          loading={loading}
        />
        <MetricCard
          label="Conv. Rate"
          value={loading ? "—" : fmtPct(summary?.conversionRate ?? 0)}
          loading={loading}
        />
        <MetricCard
          label="Ad Spend"
          value={loading ? "—" : fmt$(summary?.totalAdSpend ?? 0)}
          sub="Google + Meta"
          loading={loading}
        />
        <MetricCard
          label="Cost / Lead"
          value={loading ? "—" : summary?.costPerLead ? fmt$(summary.costPerLead) : "—"}
          loading={loading}
        />
      </div>

      {!loading && summary && (webformCount > 0 || formEventsCount > 0 || phoneEventsCount > 0) && (
        <div className="bg-card border border-border rounded-lg px-4 py-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Conversion sources</p>
          <div className="flex flex-wrap gap-4">
            {webformCount > 0 && (
              <div className="flex items-center gap-2" data-testid="stat-webform-submissions">
                <span className="w-2 h-2 rounded-full bg-chart-1 shrink-0" />
                <span className="text-sm text-foreground font-semibold">{fmtNum(webformCount)}</span>
                <span className="text-xs text-muted-foreground">Webform submissions</span>
              </div>
            )}
            {phoneEventsCount > 0 && (
              <div className="flex items-center gap-2" data-testid="stat-phone-calls">
                <span className="w-2 h-2 rounded-full bg-chart-2 shrink-0" />
                <span className="text-sm text-foreground font-semibold">{fmtNum(phoneEventsCount)}</span>
                <span className="text-xs text-muted-foreground">Phone call clicks</span>
              </div>
            )}
            {formEventsCount > 0 && (
              <div className="flex items-center gap-2" data-testid="stat-form-events">
                <span className="w-2 h-2 rounded-full bg-chart-3 shrink-0" />
                <span className="text-sm text-foreground font-semibold">{fmtNum(formEventsCount)}</span>
                <span className="text-xs text-muted-foreground">GA4 form events</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function GA4Section({
  clientId,
  params,
  period,
}: {
  clientId: number;
  params: ReturnType<typeof getPeriodParams>;
  period: PeriodState;
}) {
  const { data, isLoading, refetch } = useGetClientAnalytics(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientAnalyticsQueryKey(clientId, params) },
  });

  const trafficChartData =
    !data || isPlatformError(data)
      ? []
      : [
          { name: "Sessions", value: (data as GA4Data).sessions },
          { name: "Active Users", value: (data as GA4Data).activeUsers },
          { name: "Conversions", value: (data as GA4Data).conversions },
        ];

  const conversionChartData =
    !data || isPlatformError(data) ? [] : (data as GA4Data).conversionsByEvent;

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Google Analytics 4 — Traffic &amp; Conversions</h2>
          {data && !isPlatformError(data) && (data as GA4Data).cached && (
            <Badge variant="secondary" className="text-xs mt-1">Cached</Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => refetch()}
          data-testid="button-refresh-ga4"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-14 rounded-md" />
            ))}
          </div>
          <Skeleton className="h-48 rounded-md" />
        </div>
      )}

      {data && isPlatformError(data) && (
        <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} clientId={clientId} />
      )}

      {data && !isPlatformError(data) &&
        (() => {
          const ga4 = data as GA4Data;
          return (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
                <div className="bg-muted rounded-md p-3">
                  <p className="text-xs text-muted-foreground">Sessions</p>
                  <p className="text-lg font-bold text-foreground" data-testid="value-ga4-sessions">
                    {fmtNum(ga4.sessions)}
                  </p>
                </div>
                <div className="bg-muted rounded-md p-3">
                  <p className="text-xs text-muted-foreground">Active Users</p>
                  <p className="text-lg font-bold text-foreground" data-testid="value-ga4-users">
                    {fmtNum(ga4.activeUsers)}
                  </p>
                </div>
                <div className="bg-muted rounded-md p-3">
                  <p className="text-xs text-muted-foreground">Conversions</p>
                  <p className="text-lg font-bold text-foreground" data-testid="value-ga4-conversions">
                    {fmtNum(ga4.conversions)}
                  </p>
                </div>
                <div className="bg-muted rounded-md p-3">
                  <p className="text-xs text-muted-foreground">Conv. Rate</p>
                  <p className="text-lg font-bold text-foreground" data-testid="value-ga4-conv-rate">
                    {fmtPct(ga4.conversionRate)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                    Traffic overview
                  </p>
                  <ResponsiveContainer width="100%" height={180}>
                    <BarChart
                      data={trafficChartData}
                      layout="vertical"
                      margin={{ top: 0, right: 10, left: 10, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={80} />
                      <Tooltip formatter={(v: number) => fmtNum(v)} />
                      <Bar dataKey="value" radius={[0, 3, 3, 0]}>
                        {trafficChartData.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {conversionChartData.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                      Conversions by event
                    </p>
                    <ResponsiveContainer width="100%" height={180}>
                      <BarChart
                        data={conversionChartData}
                        margin={{ top: 0, right: 0, left: -20, bottom: 20 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10 }}
                          angle={-20}
                          textAnchor="end"
                          interval={0}
                        />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" fill={CHART_COLORS[0]} radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="mt-5 pt-5 border-t border-border">
                <GA4TrendChart clientId={clientId} mode={period.mode} anchor={period.anchor} />
              </div>
            </>
          );
        })()}
    </section>
  );
}

function GoogleAdsSection({
  clientId,
  params,
  period,
}: {
  clientId: number;
  params: ReturnType<typeof getPeriodParams>;
  period: PeriodState;
}) {
  const { data, isLoading, refetch } = useGetClientGoogleAds(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientGoogleAdsQueryKey(clientId, params) },
  });

  const chartData =
    !data || isPlatformError(data)
      ? []
      : [
          { name: "Spend ($)", value: (data as GoogleAdsData).spendUsd },
          { name: "CPC ($)", value: (data as GoogleAdsData).cpc },
          { name: "CPM ($)", value: (data as GoogleAdsData).cpm },
        ];

  const reachData =
    !data || isPlatformError(data)
      ? []
      : [
          { name: "Clicks", value: (data as GoogleAdsData).clicks },
          { name: "Impressions (00s)", value: Math.round((data as GoogleAdsData).impressions / 100) },
        ];

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Google Ads</h2>
          {data && !isPlatformError(data) && (data as GoogleAdsData).cached && (
            <Badge variant="secondary" className="text-xs mt-1">Cached</Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => refetch()}
          data-testid="button-refresh-google-ads"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-14 rounded-md" />
            ))}
          </div>
          <Skeleton className="h-40 rounded-md" />
        </div>
      )}

      {data && isPlatformError(data) && (
        <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} clientId={clientId} />
      )}

      {data && !isPlatformError(data) &&
        (() => {
          const ads = data as GoogleAdsData;
          return (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                {[
                  { label: "Spend", value: fmt$(ads.spendUsd) },
                  { label: "Clicks", value: fmtNum(ads.clicks) },
                  { label: "Impressions", value: fmtNum(ads.impressions) },
                  { label: "CPC", value: fmt$(ads.cpc) },
                  { label: "CPM", value: fmt$(ads.cpm) },
                  { label: "CTR", value: fmtPct(ads.ctr) },
                ].map(({ label, value }) => (
                  <div key={label} className="bg-muted rounded-md p-3">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p
                      className="text-base font-bold text-foreground"
                      data-testid={`value-gads-${label.toLowerCase()}`}
                    >
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Cost breakdown</p>
                  <ResponsiveContainer width="100%" height={140}>
                    <BarChart data={chartData} margin={{ top: 0, right: 0, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(v: number) => `$${v.toFixed(2)}`} />
                      <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                        {chartData.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Traffic volume</p>
                  <ResponsiveContainer width="100%" height={140}>
                    <BarChart data={reachData} margin={{ top: 0, right: 0, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                        {reachData.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i + 1]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <GoogleAdsTrendChart clientId={clientId} mode={period.mode} anchor={period.anchor} />
            </>
          );
        })()}
    </section>
  );
}

function MetaAdsSection({
  clientId,
  params,
  period,
}: {
  clientId: number;
  params: ReturnType<typeof getPeriodParams>;
  period: PeriodState;
}) {
  const { data, isLoading, refetch } = useGetClientMetaAds(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientMetaAdsQueryKey(clientId, params) },
  });

  const costData =
    !data || isPlatformError(data)
      ? []
      : [
          { name: "Spend ($)", value: (data as MetaAdsData).spendUsd },
          { name: "CPC ($)", value: (data as MetaAdsData).cpc },
          { name: "CPM ($)", value: (data as MetaAdsData).cpm },
        ];

  const reachData =
    !data || isPlatformError(data)
      ? []
      : [
          { name: "Clicks", value: (data as MetaAdsData).clicks },
          { name: "Reach (00s)", value: Math.round((data as MetaAdsData).reach / 100) },
          { name: "Impr. (00s)", value: Math.round((data as MetaAdsData).impressions / 100) },
        ];

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Meta Ads</h2>
          {data && !isPlatformError(data) && (data as MetaAdsData).cached && (
            <Badge variant="secondary" className="text-xs mt-1">Cached</Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => refetch()}
          data-testid="button-refresh-meta-ads"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-14 rounded-md" />
            ))}
          </div>
          <Skeleton className="h-40 rounded-md" />
        </div>
      )}

      {data && isPlatformError(data) && (
        <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} clientId={clientId} />
      )}

      {data && !isPlatformError(data) &&
        (() => {
          const meta = data as MetaAdsData;
          return (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                {[
                  { label: "Spend", value: fmt$(meta.spendUsd) },
                  { label: "Clicks", value: fmtNum(meta.clicks) },
                  { label: "Impressions", value: fmtNum(meta.impressions) },
                  { label: "Reach", value: fmtNum(meta.reach) },
                  { label: "CPC", value: fmt$(meta.cpc) },
                  { label: "CTR", value: fmtPct(meta.ctr) },
                ].map(({ label, value }) => (
                  <div key={label} className="bg-muted rounded-md p-3">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p
                      className="text-base font-bold text-foreground"
                      data-testid={`value-meta-${label.toLowerCase()}`}
                    >
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Cost breakdown</p>
                  <ResponsiveContainer width="100%" height={140}>
                    <BarChart data={costData} margin={{ top: 0, right: 0, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(v: number) => `$${v.toFixed(2)}`} />
                      <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                        {costData.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Audience reach</p>
                  <ResponsiveContainer width="100%" height={140}>
                    <BarChart data={reachData} margin={{ top: 0, right: 0, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                        {reachData.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i + 2]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <MetaAdsTrendChart clientId={clientId} mode={period.mode} anchor={period.anchor} />
            </>
          );
        })()}
    </section>
  );
}

const PAGE_SIZE = 10;

function WebformsSection({
  clientId,
  params,
}: {
  clientId: number;
  params: ReturnType<typeof getPeriodParams>;
}) {
  const [page, setPage] = useState(1);
  const { data, isLoading, refetch } = useGetClientWebforms(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientWebformsQueryKey(clientId, params) },
  });

  const sheets = !data || isPlatformError(data) ? null : (data as SheetsData);
  const totalPages = sheets ? Math.ceil(sheets.submissions.length / PAGE_SIZE) : 0;
  const pageRows = sheets
    ? sheets.submissions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    : [];

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Webform Submissions</h2>
          {sheets && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {fmtNum(sheets.total)} total {sheets.cached && "· Cached"}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => refetch()}
          data-testid="button-refresh-webforms"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 rounded-md" />
          ))}
        </div>
      )}

      {data && isPlatformError(data) && (
        <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} clientId={clientId} />
      )}

      {sheets &&
        (() => {
          if (sheets.submissions.length === 0) {
            return (
              <div className="text-center py-8 text-sm text-muted-foreground">
                No webform submissions in this period.
              </div>
            );
          }
          return (
            <>
              <div className="overflow-x-auto -mx-5">
                <table className="w-full text-sm" data-testid="table-webforms">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      {["Date", "Form", "Name", "Email", "Phone", "Notes"].map((h) => (
                        <th
                          key={h}
                          className="text-left px-5 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, i) => (
                      <tr
                        key={(page - 1) * PAGE_SIZE + i}
                        className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors"
                        data-testid={`row-webform-${(page - 1) * PAGE_SIZE + i}`}
                      >
                        <td className="px-5 py-2.5 whitespace-nowrap text-xs text-muted-foreground">{row.date}</td>
                        <td className="px-5 py-2.5 whitespace-nowrap text-xs font-medium">{row.formName}</td>
                        <td className="px-5 py-2.5 whitespace-nowrap text-xs">{row.contactName}</td>
                        <td className="px-5 py-2.5 whitespace-nowrap text-xs">{row.email}</td>
                        <td className="px-5 py-2.5 whitespace-nowrap text-xs">{row.phone}</td>
                        <td className="px-5 py-2.5 text-xs text-muted-foreground max-w-[200px] truncate">{row.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between px-1 pt-3 mt-1 border-t border-border">
                  <p className="text-xs text-muted-foreground">
                    Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, sheets.submissions.length)} of {fmtNum(sheets.submissions.length)}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={page === 1}
                      onClick={() => setPage((p) => p - 1)}
                      data-testid="webforms-page-prev"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </Button>
                    <span className="text-xs text-muted-foreground px-1">
                      {page} / {totalPages}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={page === totalPages}
                      onClick={() => {
                        setPage((p) => p + 1);
                      }}
                      data-testid="webforms-page-next"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          );
        })()}
    </section>
  );
}

export default function ClientDashboard() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const [period, setPeriod] = useState<PeriodState>(getDefaultPeriod());
  const [refreshing, setRefreshing] = useState(false);
  const params = getPeriodParams(period);

  const { data: client, isLoading: clientLoading } = useGetClient(clientId, {
    query: { enabled: !!clientId, queryKey: getGetClientQueryKey(clientId) },
  });

  const { data: summary, isLoading: summaryLoading, error: summaryError } = useGetClientSummary(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientSummaryQueryKey(clientId, params) },
  });

  function handleRefresh() {
    setRefreshing(true);
    Promise.all([
      qc.invalidateQueries({ queryKey: getGetClientSummaryQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientAnalyticsQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientGoogleAdsQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientMetaAdsQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientWebformsQueryKey(clientId, params) }),
    ]).finally(() => setRefreshing(false));
  }

  function handleExportCsv() {
    if (!summary || !client) return;
    const periodLabel = getPeriodLabel(period);
    const csv = buildCsvExport(summary as SummaryData);
    const filename = buildExportFilename(client.name, periodLabel);
    downloadCsv(csv, filename);
  }

  async function handleExportPdf() {
    if (!summary || !client) return;
    const periodLabel = getPeriodLabel(period);
    const doc = await buildPdfExport(summary as SummaryData, client.name, periodLabel, client.logoUrl ?? null);
    const filename = buildPdfExportFilename(client.name, periodLabel);
    downloadPdf(doc, filename);
  }

  return (
    <AppLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div>
            {clientLoading ? (
              <>
                <Skeleton className="h-6 w-40 mb-1" />
                <Skeleton className="h-4 w-28" />
              </>
            ) : (
              <>
                <div className="flex items-center gap-3">
                  {client?.logoUrl && (
                    <img
                      src={client.logoUrl}
                      alt={`${client.name} logo`}
                      className="h-10 w-auto max-w-[120px] object-contain rounded"
                      data-testid="img-client-logo"
                    />
                  )}
                  <h1 className="text-xl font-semibold text-foreground" data-testid="text-client-name">
                    {client?.name}
                  </h1>
                </div>
                <a
                  href={`https://${client?.domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-muted-foreground hover:text-primary flex items-center gap-1 w-fit"
                  data-testid="link-client-domain"
                >
                  {client?.domain}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <PeriodSelector
              state={period}
              onChange={setPeriod}
              isRefreshing={refreshing}
              onRefresh={handleRefresh}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1.5"
                  disabled={summaryLoading || !summary || !client}
                  data-testid="button-export-dropdown"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export
                  <ChevronDown className="w-3 h-3 ml-0.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem
                  onClick={handleExportCsv}
                  data-testid="button-export-csv"
                  className="gap-2 text-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleExportPdf}
                  data-testid="button-export-pdf"
                  className="gap-2 text-xs cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Export PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Link href={`/clients/${clientId}/settings`}>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                data-testid="link-client-settings"
              >
                <Settings className="w-3.5 h-3.5" />
              </Button>
            </Link>
          </div>
        </div>

        <SummaryStrip
          summary={summary as SummaryData | undefined}
          loading={summaryLoading}
          error={summaryError}
          onRetry={handleRefresh}
          clientId={clientId}
        />

        <div className="space-y-4">
          <CombinedTrendsSection clientId={clientId} anchor={period.anchor} />

          <GA4Section clientId={clientId} params={params} period={period} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <GoogleAdsSection clientId={clientId} params={params} period={period} />
            <MetaAdsSection clientId={clientId} params={params} period={period} />
          </div>

          <WebformsSection clientId={clientId} params={params} />
        </div>
      </div>
    </AppLayout>
  );
}
