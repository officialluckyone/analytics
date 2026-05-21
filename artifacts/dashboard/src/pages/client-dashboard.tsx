import { useState, useEffect } from "react";
import { useParams, Link } from "wouter";
import { useAuth } from "@clerk/react";
import { useQuery, useQueries } from "@tanstack/react-query";
import {
  useGetClientSummary,
  getClientAnalytics,
  getClientGoogleAds,
  getClientMetaAds,
  getGetClientAnalyticsQueryKey,
  getGetClientGoogleAdsQueryKey,
  getGetClientMetaAdsQueryKey,
  getGetClientSummaryQueryKey,
} from "@workspace/api-client-react";
import type { GA4Data, GoogleAdsData, MetaAdsData, PlatformError, SummaryData, SheetsData } from "@workspace/api-client-react";
import type { GA4DataExtended } from "@/lib/extended-types";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw, Download, ChevronDown, FileText } from "lucide-react";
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
  Legend,
} from "recharts";
import { format, subDays } from "date-fns";
import { queryClient as qc, DASHBOARD_REFETCH_MS } from "@/lib/queryClient";
import {
  type OverviewMode,
  MODE_CONFIG,
  buildSlots,
  niceMax,
  RotatedTick,
  PeriodSelector,
  ChartCard,
  TooltipCard,
  TrendBarChart,
  LEGEND_STYLE,
  CHART_COLORS as COLORS,
  CHANNEL_COLORS,
  RoundedTopBar,
  BarLabel,
} from "@/lib/chart-utils";

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function isNotTracked(d: unknown): boolean {
  return typeof d === "object" && d !== null && "notTracked" in d && (d as { notTracked?: boolean }).notTracked === true;
}

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
import { formatMoney, useClientCurrency, currencySymbol } from "@/lib/currency";
function fmtPct(n: number) { return n.toFixed(1) + "%"; }

function KpiCard({ label, value, sub, subWarning, loading, error }: { label: string; value: string; sub?: string; subWarning?: boolean; loading?: boolean; error?: boolean }) {
  return (
    <div
      className="group bg-card border border-border rounded-xl p-4 shadow-sm transition-all hover:shadow-md hover:border-border/80"
      data-testid={`kpi-${label.toLowerCase().replace(/[\s/]+/g, "-")}`}
    >
      <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{label}</p>
      {loading
        ? <Skeleton className="h-7 w-24 mb-1" />
        : error
          ? (
            <p className="text-sm font-medium text-muted-foreground leading-tight flex items-center gap-1.5" title="One or more data sources couldn't be loaded">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              Data unavailable
            </p>
          )
          : <p className="text-2xl font-bold text-foreground leading-tight tabular-nums">{value}</p>
      }
      {sub && !loading && !error && (
        <p
          className={`text-[11px] mt-1 flex items-center gap-1 ${subWarning ? "text-amber-600 dark:text-amber-500" : "text-muted-foreground"}`}
        >
          {subWarning && <AlertTriangle className="w-3 h-3 shrink-0" />}
          {sub}
        </p>
      )}
    </div>
  );
}

/**
 * Tiny "Updated 3 min ago" pill that shows how fresh the dashboard data is
 * and turns amber when the latest background refresh failed (but stale data
 * is still on screen). The user gets at-a-glance freshness without having to
 * babysit the page.
 */
function FreshnessIndicator({
  updatedAt,
  staleError,
  refreshing,
}: {
  updatedAt: number | null;
  staleError: boolean;
  refreshing: boolean;
}) {
  const [, force] = useState(0);
  // Re-render every 30s so "X min ago" stays accurate while idle.
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  if (!updatedAt) return null;

  const secs = Math.max(0, Math.round((Date.now() - updatedAt) / 1000));
  const rel =
    secs < 45 ? "just now"
    : secs < 90 ? "1 min ago"
    : secs < 3600 ? `${Math.round(secs / 60)} min ago`
    : secs < 7200 ? "1 hr ago"
    : `${Math.round(secs / 3600)} hr ago`;

  const tone = staleError
    ? "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300"
    : "border-border bg-muted/40 text-muted-foreground";

  const title = staleError
    ? "Latest background refresh failed — showing the last data we successfully fetched. Will retry automatically."
    : refreshing
      ? "Refreshing in the background…"
      : `Last updated ${rel}. Auto-refreshes every 5 minutes.`;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone}`}
      title={title}
      data-testid="dashboard-freshness"
    >
      {staleError ? (
        <AlertTriangle className="w-3 h-3" />
      ) : (
        <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
      )}
      {staleError ? `Stale · updated ${rel}` : `Updated ${rel}`}
    </span>
  );
}

export default function ClientDashboard() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const currency = useClientCurrency(clientId);
  const fmt$ = (n: number) => formatMoney(n, currency);
  const { getToken } = useAuth();
  const [mode, setMode] = useState<OverviewMode>("12w");
  const [customStart, setCustomStart] = useState(() => format(subDays(new Date(), 29), "yyyy-MM-dd"));
  const [customEnd, setCustomEnd] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const isCustom = mode === "custom";
  const slots = isCustom ? [] : buildSlots(mode as Exclude<OverviewMode, "custom">);

  async function fetchCustomPlatform(platform: string) {
    const token = await getToken();
    const url = `/api/clients/${clientId}/${platform}?period=custom&startDate=${customStart}&endDate=${customEnd}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // Shared options for the dashboard's data queries:
  //   - retry: 0 — we own retry behaviour explicitly via the polling interval
  //     and manual Refresh; one fast failure surfaces in the freshness pill.
  //   - refetchInterval — quietly refresh in the background every 5 minutes
  //     so the user never has to babysit the page. `inBackground: false`
  //     pauses the timer when the browser tab is hidden, so we don't burn
  //     upstream API quota for tabs the user isn't looking at.
  //   - The interval rides on the server's 15-minute LRU cache — we never
  //     pass ?refresh=true on auto-refresh, only on the manual Refresh
  //     button, so upstream APIs aren't hammered.
  const liveQueryOpts = {
    retry: 0,
    refetchInterval: DASHBOARD_REFETCH_MS,
    refetchIntervalInBackground: false,
  } as const;

  const customGA4 = useQuery({
    queryKey: ["custom-ov", "ga4", clientId, customStart, customEnd],
    queryFn: () => fetchCustomPlatform("analytics"),
    enabled: isCustom && !!clientId,
    ...liveQueryOpts,
  });
  const customGads = useQuery({
    queryKey: ["custom-ov", "gads", clientId, customStart, customEnd],
    queryFn: () => fetchCustomPlatform("google-ads"),
    enabled: isCustom && !!clientId,
    ...liveQueryOpts,
  });
  const customMeta = useQuery({
    queryKey: ["custom-ov", "meta", clientId, customStart, customEnd],
    queryFn: () => fetchCustomPlatform("meta-ads"),
    enabled: isCustom && !!clientId,
    ...liveQueryOpts,
  });

  const ga4Results = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientAnalyticsQueryKey(clientId, params),
      queryFn: () => getClientAnalytics(clientId, params),
      enabled: !!clientId,
      ...liveQueryOpts,
    })),
  });

  const gadsResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientGoogleAdsQueryKey(clientId, params),
      queryFn: () => getClientGoogleAds(clientId, params),
      enabled: !!clientId,
      ...liveQueryOpts,
    })),
  });

  const metaResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientMetaAdsQueryKey(clientId, params),
      queryFn: () => getClientMetaAds(clientId, params),
      enabled: !!clientId,
      ...liveQueryOpts,
    })),
  });

  const summaryParams = slots[slots.length - 1]?.params ?? {};
  const { data: summary, isLoading: summaryLoading } = useGetClientSummary(clientId, summaryParams, {
    query: {
      enabled: !!clientId,
      queryKey: getGetClientSummaryQueryKey(clientId, summaryParams),
      refetchInterval: DASHBOARD_REFETCH_MS,
      refetchIntervalInBackground: false,
    },
  });

  // Per-platform loading flags so KPI cards and charts only show a number
  // once *their* data source is ready. Previously a single GA4-only gate
  // meant Ads / Meta numbers rendered as 0 while still in-flight, and
  // channel charts dropped columns whose query hadn't returned yet — the
  // user had to toggle the period to force a re-render with full data.
  const ga4Loading = isCustom
    ? customGA4.isLoading
    : ga4Results.some((r) => r.isLoading);
  const gadsLoading = isCustom
    ? customGads.isLoading
    : gadsResults.some((r) => r.isLoading);
  const metaLoading = isCustom
    ? customMeta.isLoading
    : metaResults.some((r) => r.isLoading);
  const adsLoading = gadsLoading || metaLoading;
  const allLoading = ga4Loading || adsLoading;

  // Per-platform error flags. A platform is considered errored only when we
  // have NO usable data for it (i.e. the request threw / returned a
  // platform-error payload AND react-query is not still holding the last
  // successful response). Background refetch failures with stale-good data
  // do not flip this to true — the user keeps seeing the last known number
  // and the freshness pill turns amber to flag the failed refresh.
  const hasUsable = (d: unknown) =>
    d !== undefined && d !== null && !isPlatformError(d) && !isNotTracked(d);
  // Helper: did this query come back saying the platform is intentionally
  // not tracked for this client? (i.e. the user turned the toggle off in
  // Client Settings). Used to distinguish "no spend because not tracked"
  // from "no spend because the fetch failed".
  const allNotTracked = (rs: { data?: unknown }[]) =>
    rs.length > 0 && rs.every((r) => isNotTracked(r.data));
  // A platform is considered fully unavailable only when EVERY period slot
  // returned no usable data. If even a single slot succeeded we render
  // whatever we have — the chart/KPI helpers already treat missing slots as
  // zero, so partial data is far more useful than a blanket "Data
  // unavailable". This matters in production because Google's GA4 API
  // enforces a strict concurrent-request quota; firing 12 weekly queries in
  // parallel can cause a few slots to fail with 502 while most succeed, and
  // the previous `.some()` logic blanked the whole card in that case.
  const ga4Error = !ga4Loading && (isCustom
    ? !hasUsable(customGA4.data)
    : ga4Results.length > 0 && ga4Results.every((r) => !hasUsable(r.data)));
  const gadsNotTracked = isCustom
    ? isNotTracked(customGads.data)
    : allNotTracked(gadsResults);
  const metaNotTracked = isCustom
    ? isNotTracked(customMeta.data)
    : allNotTracked(metaResults);
  // A platform is only "errored" when every slot returned no usable data
  // AND the platform isn't intentionally turned off. Not-tracked platforms
  // are excluded from the totals silently rather than surfaced as errors.
  const gadsError = !gadsLoading && !gadsNotTracked && (isCustom
    ? !hasUsable(customGads.data)
    : gadsResults.length > 0 && gadsResults.every((r) => !hasUsable(r.data)));
  const metaError = !metaLoading && !metaNotTracked && (isCustom
    ? !hasUsable(customMeta.data)
    : metaResults.length > 0 && metaResults.every((r) => !hasUsable(r.data)));
  // Combined Ad Spend / CPL availability depends on which platforms are
  // expected (tracked). The card is in an error state when every expected
  // platform is failing. A "tracked + errored" platform paired with a
  // "not-tracked" platform still flips the card to error — otherwise we'd
  // silently render $0 with no warning while the only platform the client
  // actually uses is broken.
  const gadsExpected = !gadsNotTracked;
  const metaExpected = !metaNotTracked;
  const bothNotTracked = !gadsExpected && !metaExpected;
  const adsError =
    !bothNotTracked &&
    (!gadsExpected || gadsError) &&
    (!metaExpected || metaError);
  // Partial = at least one expected platform errored, but at least one
  // other expected platform is still healthy.
  const adsPartial =
    !adsError &&
    ((gadsExpected && gadsError && metaExpected && !metaError) ||
      (metaExpected && metaError && gadsExpected && !gadsError));
  const adsSubLabel = bothNotTracked
    ? "Not tracked"
    : !gadsExpected
      ? "Meta only"
      : !metaExpected
        ? "Google only"
        : adsPartial
          ? (gadsError ? "Meta only · Google Ads unavailable" : "Google only · Meta Ads unavailable")
          : "Google + Meta";

  // Freshness metadata for the "Updated X ago" pill. The pill reflects the
  // freshest successful fetch across all active queries, and shows an amber
  // state when at least one of those queries is currently in a failed
  // background-refresh state while still holding stale-good data.
  const activeQueries = isCustom
    ? [customGA4, customGads, customMeta]
    : [...ga4Results, ...gadsResults, ...metaResults];
  const freshestUpdatedAt = activeQueries.reduce<number>((max, q) => {
    const t = q.dataUpdatedAt ?? 0;
    return t > max ? t : max;
  }, 0);
  const refreshing = isManualRefreshing || activeQueries.some((q) => q.isFetching);
  const staleRefreshError = activeQueries.some(
    (q) => q.isError && hasUsable(q.data),
  );

  const periodData = slots.map(({ label }, i) => {
    const ga4Raw = ga4Results[i].data;
    const gadsRaw = gadsResults[i].data;
    const metaRaw = metaResults[i].data;
    const ga4 = ga4Raw && !isPlatformError(ga4Raw) ? ga4Raw as GA4Data : null;
    const gads = gadsRaw && !isPlatformError(gadsRaw) ? gadsRaw as GoogleAdsData : null;
    const meta = metaRaw && !isPlatformError(metaRaw) ? metaRaw as MetaAdsData : null;
    const spend = parseFloat(((gads?.spendUsd ?? 0) + (meta?.spendUsd ?? 0)).toFixed(2));
    const convs = ga4?.conversions ?? 0;
    return {
      label,
      sessions: ga4?.sessions ?? null,
      conversions: convs,
      googleSpend: gads?.spendUsd ?? 0,
      metaSpend: meta?.spendUsd ?? 0,
      totalSpend: spend,
      cpl: spend > 0 && convs > 0 ? parseFloat((spend / convs).toFixed(2)) : null,
      convRate: ga4 ? parseFloat(ga4.conversionRate.toFixed(1)) : null,
    };
  });

  const customGA4Data = !isPlatformError(customGA4.data) ? customGA4.data as GA4Data : null;
  const customGadsData = !isPlatformError(customGads.data) ? customGads.data as GoogleAdsData : null;
  const customMetaData = !isPlatformError(customMeta.data) ? customMeta.data as MetaAdsData : null;

  const totals = isCustom ? {
    sessions: customGA4Data?.sessions ?? 0,
    conversions: customGA4Data?.conversions ?? 0,
    spend: parseFloat(((customGadsData?.spendUsd ?? 0) + (customMetaData?.spendUsd ?? 0)).toFixed(2)),
  } : {
    sessions: periodData.reduce((a, d) => a + (d.sessions ?? 0), 0),
    conversions: periodData.reduce((a, d) => a + d.conversions, 0),
    spend: periodData.reduce((a, d) => a + d.totalSpend, 0),
  };
  const totConvRate = totals.sessions > 0 ? (totals.conversions / totals.sessions) * 100 : 0;
  const totCpl = totals.conversions > 0 ? totals.spend / totals.conversions : null;

  const modeLabel = isCustom ? `${customStart} – ${customEnd}` : MODE_CONFIG[mode as Exclude<OverviewMode, "custom">].label;

  const ga4ForPeriods = slots.map((_, i) => {
    const d = ga4Results[i]?.data;
    return d && !isPlatformError(d) ? d as GA4DataExtended : null;
  });

  const customSpend = parseFloat(((customGadsData?.spendUsd ?? 0) + (customMetaData?.spendUsd ?? 0)).toFixed(2));
  const customConvs = customGA4Data?.conversions ?? 0;
  const chartData = isCustom ? [{
    label: modeLabel,
    sessions: customGA4Data?.sessions ?? null,
    conversions: customConvs,
    googleSpend: customGadsData?.spendUsd ?? 0,
    metaSpend: customMetaData?.spendUsd ?? 0,
    totalSpend: customSpend,
    cpl: customSpend > 0 && customConvs > 0 ? parseFloat((customSpend / customConvs).toFixed(2)) : null,
    convRate: customGA4Data ? parseFloat(customGA4Data.conversionRate.toFixed(1)) : null,
  }] : periodData;

  const chartGA4 = isCustom ? [customGA4Data as GA4DataExtended | null] : ga4ForPeriods;

  const allDashChannelNames = Array.from(new Set(
    chartGA4.flatMap((ga4) => ga4?.dailyByChannel?.map((c) => c.channel) ?? [])
  )).sort();

  const channelTrafficData = chartData.map(({ label }, i) => {
    const ga4 = chartGA4[i];
    const entry: Record<string, number | string> = { label };
    for (const ch of allDashChannelNames) {
      entry[ch] = (ga4?.dailyByChannel ?? [])
        .filter((c) => c.channel === ch)
        .reduce((sum, c) => sum + c.sessions, 0);
    }
    return entry;
  });

  const channelConvData = chartData.map(({ label }, i) => {
    const ga4 = chartGA4[i];
    const entry: Record<string, number | string> = { label };
    for (const ch of allDashChannelNames) {
      entry[ch] = (ga4?.dailyByChannel ?? [])
        .filter((c) => c.channel === ch)
        .reduce((sum, c) => sum + (c.conversions ?? 0), 0);
    }
    return entry;
  });

  // Only render channels that actually contributed to the metric across the
  // selected period — otherwise the legend bloats with always-zero series.
  const visibleTrafficChannels = allDashChannelNames.filter((ch) =>
    channelTrafficData.reduce((s, row) => s + (Number(row[ch]) || 0), 0) > 0
  );
  const visibleConvChannels = allDashChannelNames.filter((ch) =>
    channelConvData.reduce((s, row) => s + (Number(row[ch]) || 0), 0) > 0
  );

  const channelTrafficDataWithTotal = channelTrafficData.map((row) => {
    const __total = visibleTrafficChannels.reduce((s, ch) => s + (Number(row[ch]) || 0), 0);
    const __topChannel = [...visibleTrafficChannels].reverse().find((ch) => (Number(row[ch]) || 0) > 0) ?? visibleTrafficChannels[visibleTrafficChannels.length - 1];
    return { ...row, __total, __topChannel };
  });

  const channelConvDataWithTotal = channelConvData.map((row) => {
    const __total = visibleConvChannels.reduce((s, ch) => s + (Number(row[ch]) || 0), 0);
    const __topChannel = [...visibleConvChannels].reverse().find((ch) => (Number(row[ch]) || 0) > 0) ?? visibleConvChannels[visibleConvChannels.length - 1];
    return { ...row, __total, __topChannel };
  });

  const webformsCallsData = chartData.map(({ label }, i) => {
    const ga4 = chartGA4[i];
    const phoneCalls = ga4?.phoneCalls ?? 0;
    const webformConversions = ga4?.webformConversions ?? 0;
    return { label, phoneCalls, webformConversions, __total: phoneCalls + webformConversions };
  });

  function handleExportCsv() {
    if (!summary) return;
    downloadCsv(buildCsvExport(summary as SummaryData), buildExportFilename(`client-${clientId}`, modeLabel));
  }

  async function handleExportPdf() {
    if (!summary) return;
    const doc = await buildPdfExport(summary as SummaryData, `Client ${clientId}`, modeLabel, null);
    downloadPdf(doc, buildPdfExportFilename(`client-${clientId}`, modeLabel));
  }

  /**
   * Manual refresh — bypasses the server's 15-min LRU cache by sending
   * `?refresh=true`, unlike background polling which rides the cache. Works
   * for both preset periods (multiple slots) and the custom date range, and
   * also refreshes the summary used by exports.
   *
   * We bypass react-query's queryFn (which would not pass `refresh=true`) by
   * fetching directly and then calling `setQueryData`. Errors are swallowed
   * per-platform so a single failing platform does not wipe the others'
   * freshly-fetched data — the freshness pill will surface the partial
   * failure via its stale-error state on the next render.
   */
  async function refreshOne<T = unknown>(
    platform: string,
    params: Record<string, unknown>,
    queryKey: readonly unknown[],
  ): Promise<void> {
    try {
      const token = await getToken();
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) qs.set(k, String(v));
      }
      qs.set("refresh", "true");
      const res = await fetch(`/api/clients/${clientId}/${platform}?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      // 422 / 502 still carry a structured platform-error JSON body — keep
      // it so the per-platform error path renders correctly.
      const body = (await res.json()) as T;
      qc.setQueryData(queryKey, body);
    } catch {
      // Network/parse failure: leave the previous data in place so the user
      // keeps seeing the last good number with an amber freshness pill.
    }
  }

  async function handleRefresh() {
    setIsManualRefreshing(true);
    try {
      const targets = isCustom
        ? [{
            params: { period: "custom", startDate: customStart, endDate: customEnd },
            ga4Key: ["custom-ov", "ga4", clientId, customStart, customEnd] as const,
            gadsKey: ["custom-ov", "gads", clientId, customStart, customEnd] as const,
            metaKey: ["custom-ov", "meta", clientId, customStart, customEnd] as const,
          }]
        : slots.map(({ params }) => ({
            params: params as Record<string, unknown>,
            ga4Key: getGetClientAnalyticsQueryKey(clientId, params),
            gadsKey: getGetClientGoogleAdsQueryKey(clientId, params),
            metaKey: getGetClientMetaAdsQueryKey(clientId, params),
          }));

      const jobs: Promise<void>[] = [];
      for (const t of targets) {
        jobs.push(refreshOne("analytics", t.params, t.ga4Key));
        jobs.push(refreshOne("google-ads", t.params, t.gadsKey));
        jobs.push(refreshOne("meta-ads", t.params, t.metaKey));
      }
      // Summary backs the Export buttons — refresh it alongside the KPIs so
      // a freshly-exported PDF reflects the same numbers the user just saw.
      jobs.push(
        refreshOne(
          "summary",
          summaryParams as unknown as Record<string, unknown>,
          getGetClientSummaryQueryKey(clientId, summaryParams),
        ),
      );

      await Promise.all(jobs);
    } finally {
      setIsManualRefreshing(false);
    }
  }

  return (
    <ClientLayout>
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Overview</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Aggregated performance across all platforms</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap" data-testid="overview-period-selector">
            <PeriodSelector
              mode={mode} setMode={setMode}
              customStart={customStart} setCustomStart={setCustomStart}
              customEnd={customEnd} setCustomEnd={setCustomEnd}
              modes={["4w", "12w", "6m", "12m", "custom"]}
            />
            <FreshnessIndicator
              updatedAt={freshestUpdatedAt || null}
              staleError={staleRefreshError}
              refreshing={refreshing}
            />
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={handleRefresh}
              title="Refresh data now (bypasses server cache)"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" disabled={summaryLoading || !summary} data-testid="button-export-dropdown">
                  <Download className="w-3.5 h-3.5" />
                  Export
                  <ChevronDown className="w-3 h-3 ml-0.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem onClick={handleExportCsv} data-testid="button-export-csv" className="gap-2 text-xs cursor-pointer">
                  <Download className="w-3.5 h-3.5" />Export CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportPdf} data-testid="button-export-pdf" className="gap-2 text-xs cursor-pointer">
                  <FileText className="w-3.5 h-3.5" />Export PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* KPI Strip — each card gated only by the platform(s) it depends on. */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
          <KpiCard label="Traffic" value={fmtNum(totals.sessions)} sub="Sessions" loading={ga4Loading} error={ga4Error} />
          <KpiCard label="Conversions" value={fmtNum(totals.conversions)} loading={ga4Loading} error={ga4Error} />
          <KpiCard label="Conv. Rate" value={fmtPct(totConvRate)} loading={ga4Loading} error={ga4Error} />
          <KpiCard label="Ad Spend" value={fmt$(totals.spend)} sub={adsSubLabel} subWarning={adsPartial} loading={adsLoading} error={adsError} />
          <KpiCard
            label="Cost / Lead"
            value={totCpl ? fmt$(totCpl) : "—"}
            sub={adsPartial ? adsSubLabel : undefined}
            subWarning={adsPartial}
            loading={ga4Loading || adsLoading}
            error={ga4Error || adsError}
          />
        </div>

        <div className="space-y-4">
          <>
            {/* Row 1: Traffic + Conversions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ChartCard title={`Traffic (Sessions) — ${modeLabel}`} loading={ga4Loading} error={ga4Error}>
                <TrendBarChart
                  data={chartData}
                  dataKey="sessions"
                  name="Sessions"
                  color={COLORS.sessions}
                  height={300}
                  valueFormatter={fmtNum}
                />
              </ChartCard>

              <ChartCard title={`Conversions — ${modeLabel}`} loading={ga4Loading} error={ga4Error}>
                <TrendBarChart
                  data={chartData}
                  dataKey="conversions"
                  name="Conversions"
                  color={COLORS.conversions}
                  height={300}
                  valueFormatter={fmtNum}
                />
              </ChartCard>
            </div>

            {/* Row 2: Ad Spend + Webforms & Calls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {(() => {
                // Hide zero-total series from legend AND ensure the top
                // visible bar in the stack gets the rounded top radius.
                const totalGoogle = chartData.reduce((a, d) => a + (d.googleSpend ?? 0), 0);
                const totalMeta = chartData.reduce((a, d) => a + (d.metaSpend ?? 0), 0);
                const bars: { key: "googleSpend" | "metaSpend"; name: string; color: string }[] = [];
                if (totalGoogle > 0) bars.push({ key: "googleSpend", name: "Google Ads", color: COLORS.googleAds });
                if (totalMeta > 0) bars.push({ key: "metaSpend", name: "Meta Ads", color: COLORS.metaAds });
                const adSpendData = chartData.map((row) => {
                  const __total = bars.reduce((s, b) => s + (row[b.key] ?? 0), 0);
                  const __topChannel = [...bars].reverse().find((b) => (row[b.key] ?? 0) > 0)?.key ?? bars[bars.length - 1]?.key;
                  return { ...row, __total, __topChannel };
                });
                return (
                  <ChartCard title={`Ad Spend by Platform (${currencySymbol(currency).trim()}) — ${modeLabel}`} loading={adsLoading} error={adsError}>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={adSpendData} margin={{ top: 16, right: 8, left: -10, bottom: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                        <XAxis dataKey="label" tick={RotatedTick} interval={0} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} domain={[0, niceMax(adSpendData.map((d) => d.__total))]} />
                        <Tooltip content={(props) => <TooltipCard {...(props as Parameters<typeof TooltipCard>[0])} formatter={(v) => fmt$(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                        <Legend wrapperStyle={LEGEND_STYLE} />
                        {bars.map((b, i) => (
                          <Bar
                            key={b.key}
                            dataKey={b.key}
                            name={b.name}
                            fill={b.color}
                            stackId="spend"
                            shape={RoundedTopBar}
                          >
                            {i === bars.length - 1 && BarLabel({ dataKey: "__total", formatter: fmt$ })}
                          </Bar>
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                );
              })()}

              {(() => {
                const totalWf = webformsCallsData.reduce((a, d) => a + (d.webformConversions ?? 0), 0);
                const totalPh = webformsCallsData.reduce((a, d) => a + (d.phoneCalls ?? 0), 0);
                const bars: { key: "webformConversions" | "phoneCalls"; name: string; color: string }[] = [];
                if (totalWf > 0) bars.push({ key: "webformConversions", name: "Webform Submissions", color: COLORS.webforms });
                if (totalPh > 0) bars.push({ key: "phoneCalls", name: "Phone Calls", color: COLORS.phone });
                const wfData = webformsCallsData.map((row) => ({
                  ...row,
                  __topChannel: [...bars].reverse().find((b) => (row[b.key] ?? 0) > 0)?.key ?? bars[bars.length - 1]?.key,
                }));
                return (
                  <ChartCard title="Webforms & Phone Calls" subtitle={modeLabel} loading={ga4Loading} error={ga4Error}>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={wfData} margin={{ top: 16, right: 8, left: -16, bottom: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                        <XAxis dataKey="label" tick={RotatedTick} interval={0} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} domain={[0, niceMax(wfData.map((d) => d.__total))]} />
                        <Tooltip content={(props) => <TooltipCard {...(props as Parameters<typeof TooltipCard>[0])} formatter={(v) => fmtNum(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                        <Legend wrapperStyle={LEGEND_STYLE} />
                        {bars.map((b, i) => (
                          <Bar
                            key={b.key}
                            dataKey={b.key}
                            name={b.name}
                            fill={b.color}
                            stackId="wf"
                            shape={RoundedTopBar}
                          >
                            {i === bars.length - 1 && BarLabel({ dataKey: "__total", formatter: fmtNum })}
                          </Bar>
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                );
              })()}
            </div>

            {/* Row 3: Conversion Rate + CPL */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ChartCard title="Conversion Rate (%)" subtitle={modeLabel} loading={ga4Loading} error={ga4Error}>
                <TrendBarChart
                  data={chartData}
                  dataKey="convRate"
                  name="Conv. Rate"
                  color={COLORS.conversions}
                  height={300}
                  valueFormatter={(v) => v.toFixed(1) + "%"}
                />
              </ChartCard>

              <ChartCard title={`Cost per Lead (${currencySymbol(currency).trim()})`} subtitle={modeLabel} loading={ga4Loading || adsLoading} error={ga4Error || adsError}>
                <TrendBarChart
                  data={chartData}
                  dataKey="cpl"
                  name="CPL"
                  color={COLORS.cpl}
                  height={300}
                  valueFormatter={fmt$}
                />
              </ChartCard>
            </div>

            {/* Row 4: Traffic by Channel + Conversions by Channel
                Render placeholders while GA4 loads (so channels don't appear
                to "pop in" one by one) and when GA4 errored (so the user
                sees an explicit error instead of a missing section). Once
                loaded successfully, only show charts with non-zero series. */}
            {(ga4Loading || ga4Error || visibleTrafficChannels.length > 0 || visibleConvChannels.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(ga4Loading || ga4Error || visibleTrafficChannels.length > 0) && (
                  <ChartCard title="Traffic by Lead Source (Sessions)" loading={ga4Loading} error={ga4Error}>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={channelTrafficDataWithTotal} margin={{ top: 16, right: 8, left: -16, bottom: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                        <XAxis dataKey="label" tick={RotatedTick} interval={0} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} domain={[0, niceMax(channelTrafficDataWithTotal.map((r) => r.__total as number))]} />
                        <Tooltip content={(props) => <TooltipCard {...(props as Parameters<typeof TooltipCard>[0])} formatter={(v) => fmtNum(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                        <Legend wrapperStyle={LEGEND_STYLE} />
                        {visibleTrafficChannels.map((ch, idx) => (
                          <Bar
                            key={ch}
                            dataKey={ch}
                            name={ch}
                            fill={CHANNEL_COLORS[idx % CHANNEL_COLORS.length]}
                            stackId="ch"
                            shape={RoundedTopBar}
                          >
                            {idx === visibleTrafficChannels.length - 1 && BarLabel({ dataKey: "__total", formatter: fmtNum })}
                          </Bar>
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                )}

                {(ga4Loading || ga4Error || visibleConvChannels.length > 0) && (
                  <ChartCard title="Conversions by Lead Source" loading={ga4Loading} error={ga4Error}>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={channelConvDataWithTotal} margin={{ top: 16, right: 8, left: -16, bottom: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
                        <XAxis dataKey="label" tick={RotatedTick} interval={0} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }} axisLine={false} tickLine={false} domain={[0, niceMax(channelConvDataWithTotal.map((r) => r.__total as number))]} />
                        <Tooltip content={(props) => <TooltipCard {...(props as Parameters<typeof TooltipCard>[0])} formatter={(v) => fmtNum(v)} />} cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }} />
                        <Legend wrapperStyle={LEGEND_STYLE} />
                        {visibleConvChannels.map((ch, idx) => (
                          <Bar
                            key={ch}
                            dataKey={ch}
                            name={ch}
                            fill={CHANNEL_COLORS[idx % CHANNEL_COLORS.length]}
                            stackId="ch"
                            shape={RoundedTopBar}
                          >
                            {idx === visibleConvChannels.length - 1 && BarLabel({ dataKey: "__total", formatter: fmtNum })}
                          </Bar>
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                )}
              </div>
            )}
          </>

          {/* Period summary table */}
          <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-border">
              <p className="text-sm font-semibold text-foreground">Period Summary</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-muted/50 border-b border-border">
                    {["Period", "Sessions", "Conversions", "Conv. Rate", "Ad Spend", "CPL"].map((h) => (
                      <th key={h} className="text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {allLoading
                    ? [1, 2, 3].map((i) => (
                        <tr key={i} className="border-b border-border">
                          {[1, 2, 3, 4, 5, 6].map((j) => (
                            <td key={j} className="px-4 py-2"><Skeleton className="h-4 w-16" /></td>
                          ))}
                        </tr>
                      ))
                    : chartData.map((d) => (
                        <tr key={d.label} className="border-b border-border last:border-0 hover:bg-muted/20">
                          <td className="px-4 py-2 font-medium text-foreground whitespace-nowrap">{d.label}</td>
                          <td className="px-4 py-2 text-foreground">{d.sessions !== null ? fmtNum(d.sessions) : "—"}</td>
                          <td className="px-4 py-2 text-foreground">{fmtNum(d.conversions)}</td>
                          <td className="px-4 py-2 text-foreground">{d.convRate !== null ? fmtPct(d.convRate) : "—"}</td>
                          <td className="px-4 py-2 text-foreground">{fmt$(d.totalSpend)}</td>
                          <td className="px-4 py-2 text-foreground">{d.cpl !== null ? fmt$(d.cpl) : "—"}</td>
                        </tr>
                      ))
                  }
                  {!allLoading && (
                    <tr className="bg-muted/30 font-semibold">
                      <td className="px-4 py-2 text-foreground">Total</td>
                      <td className="px-4 py-2 text-foreground">{fmtNum(totals.sessions)}</td>
                      <td className="px-4 py-2 text-foreground">{fmtNum(totals.conversions)}</td>
                      <td className="px-4 py-2 text-foreground">{fmtPct(totConvRate)}</td>
                      <td className="px-4 py-2 text-foreground">{fmt$(totals.spend)}</td>
                      <td className="px-4 py-2 text-foreground">{totCpl ? fmt$(totCpl) : "—"}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </ClientLayout>
  );
}
