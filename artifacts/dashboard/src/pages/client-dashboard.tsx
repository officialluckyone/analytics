import { useState } from "react";
import { useParams, Link } from "wouter";
import { useQueries } from "@tanstack/react-query";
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
import { cn } from "@/lib/utils";
import { addWeeks, addMonths, startOfWeek, format } from "date-fns";
import { queryClient as qc } from "@/lib/queryClient";

type OverviewMode = "4w" | "12w" | "6m" | "12m";

const MODE_CONFIG: Record<OverviewMode, { count: number; periodMode: "weekly" | "monthly"; label: string }> = {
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

function buildSlots(mode: OverviewMode) {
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
  const [mode, setMode] = useState<OverviewMode>("12w");

  const slots = buildSlots(mode);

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

  const allLoading = ga4Results.some((r) => r.isLoading);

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

  const totals = {
    sessions: periodData.reduce((a, d) => a + (d.sessions ?? 0), 0),
    conversions: periodData.reduce((a, d) => a + d.conversions, 0),
    spend: periodData.reduce((a, d) => a + d.totalSpend, 0),
  };
  const totConvRate = totals.sessions > 0 ? (totals.conversions / totals.sessions) * 100 : 0;
  const totCpl = totals.conversions > 0 ? totals.spend / totals.conversions : null;

  function handleExportCsv() {
    if (!summary) return;
    const label = MODE_CONFIG[mode].label;
    downloadCsv(buildCsvExport(summary as SummaryData), buildExportFilename(`client-${clientId}`, label));
  }

  async function handleExportPdf() {
    if (!summary) return;
    const label = MODE_CONFIG[mode].label;
    const doc = await buildPdfExport(summary as SummaryData, `Client ${clientId}`, label, null);
    downloadPdf(doc, buildPdfExportFilename(`client-${clientId}`, label));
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
              {(["4w", "12w", "6m", "12m"] as OverviewMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  data-testid={`period-${m}`}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0",
                    mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                  )}
                >
                  {MODE_CONFIG[m].label}
                </button>
              ))}
            </div>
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
          {/* Traffic & Conversions chart */}
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
              Traffic &amp; Conversions — {MODE_CONFIG[mode].label}
            </p>
            {allLoading ? (
              <Skeleton className="h-52 w-full rounded-md" />
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={periodData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: number) => fmtNum(v)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="sessions" name="Sessions" fill={COLORS.sessions} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="conversions" name="Conversions" fill={COLORS.conversions} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Ad Spend by platform */}
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
              Ad Spend by Platform ($) — {MODE_CONFIG[mode].label}
            </p>
            {allLoading ? (
              <Skeleton className="h-52 w-full rounded-md" />
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={periodData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: number) => fmt$(v)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="googleSpend" name="Google Ads" fill={COLORS.googleAds} stackId="spend" />
                  <Bar dataKey="metaSpend" name="Meta Ads" fill={COLORS.metaAds} stackId="spend" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Conversion Rate chart */}
            <div className="bg-card border border-border rounded-lg p-5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                Conversion Rate (%)
              </p>
              {allLoading ? (
                <Skeleton className="h-40 w-full rounded-md" />
              ) : (
                <ResponsiveContainer width="100%" height={170}>
                  <BarChart data={periodData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} unit="%" />
                    <Tooltip formatter={(v: number) => fmtPct(v)} />
                    <Bar dataKey="convRate" name="Conv. Rate" fill={COLORS.conversions} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* CPL chart */}
            <div className="bg-card border border-border rounded-lg p-5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                Cost per Lead ($)
              </p>
              {allLoading ? (
                <Skeleton className="h-40 w-full rounded-md" />
              ) : (
                <ResponsiveContainer width="100%" height={170}>
                  <BarChart data={periodData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: number) => fmt$(v)} />
                    <Bar dataKey="cpl" name="CPL" fill={COLORS.cpl} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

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
                    : periodData.map((d) => (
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
