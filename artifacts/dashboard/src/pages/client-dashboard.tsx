import { useState } from "react";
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
  LabelList,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { cn } from "@/lib/utils";
import { addWeeks, addMonths, startOfWeek, format, subDays } from "date-fns";
import { queryClient as qc } from "@/lib/queryClient";

type OverviewMode = "4w" | "12w" | "6m" | "12m" | "custom";

const MODE_CONFIG: Record<Exclude<OverviewMode, "custom">, { count: number; periodMode: "weekly" | "monthly"; label: string }> = {
  "4w": { count: 4, periodMode: "weekly", label: "4 Weeks" },
  "12w": { count: 12, periodMode: "weekly", label: "12 Weeks" },
  "6m": { count: 6, periodMode: "monthly", label: "6 Months" },
  "12m": { count: 12, periodMode: "monthly", label: "12 Months" },
};

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
function fmt$(n: number) { return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtPct(n: number) { return n.toFixed(1) + "%"; }

function buildSlots(mode: Exclude<OverviewMode, "custom">) {
  const { count, periodMode } = MODE_CONFIG[mode];
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    if (periodMode === "weekly") {
      const ws = startOfWeek(addWeeks(now, -(count - 1 - i)), { weekStartsOn: 1 });
      return { params: { period: "weekly" as const, date: format(ws, "yyyy-MM-dd") }, label: format(ws, "d MMM") };
    }
    const m = addMonths(now, -(count - 1 - i));
    return { params: { period: "monthly" as const, month: format(m, "yyyy-MM") }, label: format(m, "MMM yy") };
  });
}

function KpiCard({ label, value, sub, loading }: { label: string; value: string; sub?: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-lg p-4" data-testid={`kpi-${label.toLowerCase().replace(/[\s/]+/g, "-")}`}>
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">{label}</p>
      {loading ? <Skeleton className="h-7 w-24 mb-1" /> : <p className="text-2xl font-bold text-foreground leading-tight">{value}</p>}
      {sub && !loading && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

function niceMax(values: (number | null | undefined)[]): number {
  const nums = values.filter((v): v is number => v != null && isFinite(v));
  if (!nums.length) return 10;
  const max = Math.max(...nums);
  if (max === 0) return 10;
  const padded = max * 1.25;
  const magnitude = Math.pow(10, Math.floor(Math.log10(padded)));
  return Math.ceil(padded / magnitude) * magnitude;
}

function RotatedTick({ x = 0, y = 0, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={4} textAnchor="end" fill="hsl(215,16%,47%)" fontSize={10} transform="rotate(-45)">
        {payload?.value}
      </text>
    </g>
  );
}

const COLORS = {
  sessions: "hsl(217,91%,60%)",
  conversions: "hsl(142,71%,45%)",
  googleAds: "hsl(38,92%,50%)",
  metaAds: "hsl(199,89%,48%)",
  cpl: "hsl(286,65%,52%)",
};

export default function ClientDashboard() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const { getToken } = useAuth();
  const [mode, setMode] = useState<OverviewMode>("12w");
  const [customStart, setCustomStart] = useState(() => format(subDays(new Date(), 29), "yyyy-MM-dd"));
  const [customEnd, setCustomEnd] = useState(() => format(new Date(), "yyyy-MM-dd"));

  const isCustom = mode === "custom";
  const slots = isCustom ? [] : buildSlots(mode as Exclude<OverviewMode, "custom">);

  async function fetchCustomPlatform(platform: string) {
    const token = await getToken();
    const url = `/api/clients/${clientId}/${platform}?period=custom&startDate=${customStart}&endDate=${customEnd}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  const customGA4 = useQuery({
    queryKey: ["custom-ov", "ga4", clientId, customStart, customEnd],
    queryFn: () => fetchCustomPlatform("analytics"),
    enabled: isCustom && !!clientId,
    retry: 0,
  });
  const customGads = useQuery({
    queryKey: ["custom-ov", "gads", clientId, customStart, customEnd],
    queryFn: () => fetchCustomPlatform("google-ads"),
    enabled: isCustom && !!clientId,
    retry: 0,
  });
  const customMeta = useQuery({
    queryKey: ["custom-ov", "meta", clientId, customStart, customEnd],
    queryFn: () => fetchCustomPlatform("meta-ads"),
    enabled: isCustom && !!clientId,
    retry: 0,
  });

  const ga4Results = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientAnalyticsQueryKey(clientId, params),
      queryFn: () => getClientAnalytics(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const gadsResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientGoogleAdsQueryKey(clientId, params),
      queryFn: () => getClientGoogleAds(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const metaResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientMetaAdsQueryKey(clientId, params),
      queryFn: () => getClientMetaAds(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const summaryParams = slots[slots.length - 1]?.params ?? {};
  const { data: summary, isLoading: summaryLoading } = useGetClientSummary(clientId, summaryParams, {
    query: { enabled: !!clientId, queryKey: getGetClientSummaryQueryKey(clientId, summaryParams) },
  });

  const allLoading = isCustom
    ? (customGA4.isLoading || customGads.isLoading || customMeta.isLoading)
    : ga4Results.some((r) => r.isLoading);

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

  const CHANNEL_COLORS = [
    "hsl(217,91%,60%)", "hsl(142,71%,45%)", "hsl(38,92%,50%)",
    "hsl(199,89%,48%)", "hsl(286,65%,52%)", "hsl(0,72%,51%)", "hsl(330,81%,60%)",
  ];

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

  const channelTrafficDataWithTotal = channelTrafficData.map((row) => ({
    ...row,
    __total: allDashChannelNames.reduce((s, ch) => s + (Number(row[ch]) || 0), 0),
  }));

  const channelConvDataWithTotal = channelConvData.map((row) => ({
    ...row,
    __total: allDashChannelNames.reduce((s, ch) => s + (Number(row[ch]) || 0), 0),
  }));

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

  function handleRefresh() {
    slots.forEach(({ params }) => {
      qc.invalidateQueries({ queryKey: getGetClientAnalyticsQueryKey(clientId, params) });
      qc.invalidateQueries({ queryKey: getGetClientGoogleAdsQueryKey(clientId, params) });
      qc.invalidateQueries({ queryKey: getGetClientMetaAdsQueryKey(clientId, params) });
    });
  }

  return (
    <ClientLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Overview</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Aggregated performance across all platforms</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center rounded-md border border-border overflow-hidden bg-background" data-testid="overview-period-selector">
              {(["4w", "12w", "6m", "12m", "custom"] as OverviewMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  data-testid={`period-${m}`}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0",
                    mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                  )}
                >
                  {m === "custom" ? "Custom" : MODE_CONFIG[m].label}
                </button>
              ))}
            </div>
            {isCustom && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                />
                <span className="text-muted-foreground">–</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                />
              </div>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={handleRefresh}
              title="Refresh data"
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

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
          <KpiCard label="Traffic" value={allLoading ? "—" : fmtNum(totals.sessions)} sub="Sessions" loading={allLoading} />
          <KpiCard label="Conversions" value={allLoading ? "—" : fmtNum(totals.conversions)} loading={allLoading} />
          <KpiCard label="Conv. Rate" value={allLoading ? "—" : fmtPct(totConvRate)} loading={allLoading} />
          <KpiCard label="Ad Spend" value={allLoading ? "—" : fmt$(totals.spend)} sub="Google + Meta" loading={allLoading} />
          <KpiCard label="Cost / Lead" value={allLoading ? "—" : totCpl ? fmt$(totCpl) : "—"} loading={allLoading} />
        </div>

        <div className="space-y-4">
          <>
            {/* Row 1: Traffic + Conversions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Traffic (Sessions) — {modeLabel}
                </p>
                {allLoading ? (
                  <Skeleton className="h-52 w-full rounded-md" />
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={chartData} margin={{ top: 20, right: 4, left: -20, bottom: 35 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(chartData.map((d) => d.sessions))]} />
                      <Tooltip formatter={(v: number) => fmtNum(v)} />
                      <Bar dataKey="sessions" name="Sessions" fill={COLORS.sessions} radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="sessions" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Conversions — {modeLabel}
                </p>
                {allLoading ? (
                  <Skeleton className="h-52 w-full rounded-md" />
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={chartData} margin={{ top: 20, right: 4, left: -20, bottom: 35 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(chartData.map((d) => d.conversions))]} />
                      <Tooltip formatter={(v: number) => fmtNum(v)} />
                      <Bar dataKey="conversions" name="Conversions" fill={COLORS.conversions} radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="conversions" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Row 2: Ad Spend + Webforms & Calls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Ad Spend by Platform ($) — {modeLabel}
                </p>
                {allLoading ? (
                  <Skeleton className="h-52 w-full rounded-md" />
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={chartData} margin={{ top: 20, right: 4, left: -10, bottom: 35 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(chartData.map((d) => (d.googleSpend ?? 0) + (d.metaSpend ?? 0)))]} />
                      <Tooltip formatter={(v: number) => fmt$(v)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="googleSpend" name="Google Ads" fill={COLORS.googleAds} stackId="spend" />
                      <Bar dataKey="metaSpend" name="Meta Ads" fill={COLORS.metaAds} stackId="spend" radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="totalSpend" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmt$(v) : ""} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Webforms & Phone Calls
                </p>
                {allLoading ? (
                  <Skeleton className="h-52 w-full rounded-md" />
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={webformsCallsData} margin={{ top: 20, right: 4, left: -20, bottom: 35 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(webformsCallsData.map((d) => d.__total))]} />
                      <Tooltip formatter={(v: number) => fmtNum(v)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="webformConversions" name="Webform Submissions" fill={COLORS.sessions} stackId="wf" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="phoneCalls" name="Phone Calls" fill={COLORS.conversions} stackId="wf" radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="__total" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Row 3: Conversion Rate + CPL */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Conversion Rate (%)
                </p>
                {allLoading ? (
                  <Skeleton className="h-52 w-full rounded-md" />
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={chartData} margin={{ top: 20, right: 4, left: -20, bottom: 35 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} unit="%" domain={[0, niceMax(chartData.map((d) => d.convRate))]} />
                      <Tooltip formatter={(v: number) => fmtPct(v)} />
                      <Bar dataKey="convRate" name="Conv. Rate" fill={COLORS.conversions} radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="convRate" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtPct(v) : ""} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="bg-card border border-border rounded-lg p-5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                  Cost per Lead ($)
                </p>
                {allLoading ? (
                  <Skeleton className="h-52 w-full rounded-md" />
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={chartData} margin={{ top: 20, right: 4, left: -10, bottom: 35 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                      <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(chartData.map((d) => d.cpl))]} />
                      <Tooltip formatter={(v: number) => fmt$(v)} />
                      <Bar dataKey="cpl" name="CPL" fill={COLORS.cpl} radius={[3, 3, 0, 0]}>
                        <LabelList dataKey="cpl" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmt$(v) : ""} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Row 4: Traffic by Channel + Conversions by Channel (conditional) */}
            {allDashChannelNames.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-card border border-border rounded-lg p-5">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Traffic by Lead Source (Sessions)
                  </p>
                  {allLoading ? (
                    <Skeleton className="h-52 w-full rounded-md" />
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={channelTrafficDataWithTotal} margin={{ top: 20, right: 4, left: -20, bottom: 35 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                        <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(channelTrafficDataWithTotal.map((r) => r.__total as number))]} />
                        <Tooltip formatter={(v: number) => fmtNum(v)} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        {allDashChannelNames.map((ch, idx) => (
                          <Bar key={ch} dataKey={ch} name={ch} fill={CHANNEL_COLORS[idx % CHANNEL_COLORS.length]} stackId="ch">
                            {idx === allDashChannelNames.length - 1 && (
                              <LabelList dataKey="__total" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                            )}
                          </Bar>
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="bg-card border border-border rounded-lg p-5">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                    Conversions by Lead Source
                  </p>
                  {allLoading ? (
                    <Skeleton className="h-52 w-full rounded-md" />
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={channelConvDataWithTotal} margin={{ top: 20, right: 4, left: -20, bottom: 35 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                        <XAxis dataKey="label" tick={RotatedTick} interval={0} />
                        <YAxis tick={{ fontSize: 10 }} domain={[0, niceMax(channelConvDataWithTotal.map((r) => r.__total as number))]} />
                        <Tooltip formatter={(v: number) => fmtNum(v)} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        {allDashChannelNames.map((ch, idx) => (
                          <Bar key={ch} dataKey={ch} name={ch} fill={CHANNEL_COLORS[idx % CHANNEL_COLORS.length]} stackId="ch">
                            {idx === allDashChannelNames.length - 1 && (
                              <LabelList dataKey="__total" position="top" style={{ fontSize: 9, fill: "hsl(215,16%,47%)" }} formatter={(v: unknown) => (typeof v === "number" && v > 0) ? fmtNum(v) : ""} />
                            )}
                          </Bar>
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            )}
          </>

          {/* Period summary table */}
          <div className="bg-card border border-border rounded-lg overflow-hidden">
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
