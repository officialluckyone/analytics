import { useState } from "react";
import { useParams } from "wouter";
import { useAuth } from "@clerk/react";
import { useQuery } from "@tanstack/react-query";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Download, RefreshCw, ChevronUp, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { downloadCsv } from "@/lib/export";
import { format, subDays, startOfMonth, endOfMonth } from "date-fns";
import type {
  RawGA4TrafficRow, RawGA4EventRow, RawGoogleAdsRow, RawMetaAdsRow, RawDataResponse,
} from "@/lib/extended-types";

type Tab = "ga4-traffic" | "ga4-events" | "google-ads" | "meta-ads";
type PeriodMode = "thisweek" | "thismonth" | "last30";
type SortDir = "asc" | "desc";

const TAB_LABELS: Record<Tab, string> = {
  "ga4-traffic": "GA4 Traffic",
  "ga4-events": "GA4 Key Events",
  "google-ads": "Google Ads",
  "meta-ads": "Meta Ads",
};

const PAGE_SIZE = 25;

function getPeriodParam(mode: PeriodMode): string {
  const now = new Date();
  if (mode === "thisweek") return "weekly&date=" + format(now, "yyyy-MM-dd");
  if (mode === "thismonth") {
    return "monthly&month=" + format(now, "yyyy-MM");
  }
  return `custom&startDate=${format(subDays(now, 29), "yyyy-MM-dd")}&endDate=${format(now, "yyyy-MM-dd")}`;
}

function fmtNum(n: number | null | undefined) {
  if (n == null) return "—";
  return Number(n).toLocaleString("en-AU", { maximumFractionDigits: 4 });
}
import { formatMoney, useClientCurrency } from "@/lib/currency";
function fmtPct(n: number | null | undefined) {
  if (n == null) return "—";
  return Number(n).toFixed(2) + "%";
}

function SortIcon({ col, sortCol, sortDir }: { col: string; sortCol: string; sortDir: SortDir }) {
  if (col !== sortCol) return null;
  return sortDir === "asc" ? <ChevronUp className="w-3 h-3 inline ml-0.5" /> : <ChevronDown className="w-3 h-3 inline ml-0.5" />;
}

interface TableColumn<T> {
  key: keyof T;
  label: string;
  fmt?: (v: unknown) => string;
  numeric?: boolean;
}

function DataTable<T extends Record<string, unknown>>({
  columns,
  rows,
  isLoading,
  error,
  onExport,
}: {
  columns: TableColumn<T>[];
  rows: T[];
  isLoading: boolean;
  error?: boolean;
  onExport?: () => void;
}) {
  const [sortCol, setSortCol] = useState<string>(String(columns[0]?.key ?? ""));
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);

  function handleSort(key: string) {
    if (sortCol === key) setDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortCol(key); setDir("desc"); }
    setPage(1);
  }
  function setDir(d: SortDir) { setSortDir(d); }

  const sorted = [...rows].sort((a, b) => {
    const av = a[sortCol as keyof T];
    const bv = b[sortCol as keyof T];
    const cmp = typeof av === "number" && typeof bv === "number"
      ? av - bv
      : String(av ?? "").localeCompare(String(bv ?? ""));
    return sortDir === "asc" ? cmp : -cmp;
  });

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const pageRows = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  if (isLoading) return (
    <div className="space-y-2 p-4">
      {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-8 w-full rounded-md" />)}
    </div>
  );

  if (error) return (
    <div className="p-6 flex items-center gap-3 text-muted-foreground">
      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
      <p className="text-sm">Data not available. Configure platform credentials to see raw data.</p>
    </div>
  );

  if (!rows.length) return (
    <div className="p-8 text-center text-sm text-muted-foreground">
      No data available for this period.
    </div>
  );

  return (
    <div>
      {onExport && (
        <div className="px-4 py-2 border-b border-border flex justify-end">
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={onExport}>
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-20">
            <tr className="border-b border-border">
              {columns.map((col, idx) => (
                <th
                  key={String(col.key)}
                  className={cn(
                    "text-left px-4 py-2 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap cursor-pointer hover:text-foreground select-none bg-muted sticky top-0",
                    idx === 0 && "left-0 z-30 after:content-[''] after:absolute after:top-0 after:right-0 after:h-full after:w-4 after:pointer-events-none after:shadow-[inset_8px_0_8px_-8px_rgba(0,0,0,0.12)]",
                  )}
                  onClick={() => handleSort(String(col.key))}
                >
                  {col.label}
                  <SortIcon col={String(col.key)} sortCol={sortCol} sortDir={sortDir} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, i) => (
              <tr key={i} className="group border-b border-border last:border-0 hover:bg-accent">
                {columns.map((col, idx) => {
                  const v = row[col.key];
                  const display = col.fmt ? col.fmt(v) : (v != null ? String(v) : "—");
                  return (
                    <td
                      key={String(col.key)}
                      className={cn(
                        "px-4 py-2 text-foreground whitespace-nowrap",
                        col.numeric && "text-right font-mono",
                        idx === 0 && "sticky left-0 z-10 bg-card group-hover:bg-accent font-medium after:content-[''] after:absolute after:top-0 after:right-0 after:h-full after:w-4 after:pointer-events-none after:shadow-[inset_8px_0_8px_-8px_rgba(0,0,0,0.12)]",
                      )}
                    >
                      {display}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-2 border-t border-border">
          <p className="text-xs text-muted-foreground">
            {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, sorted.length)} of {sorted.length.toLocaleString()} rows
          </p>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="h-7 w-7" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronUp className="w-3.5 h-3.5" />
            </Button>
            <span className="text-xs text-muted-foreground px-1">{page} / {totalPages}</span>
            <Button variant="ghost" size="icon" className="h-7 w-7" disabled={page === totalPages} onClick={() => setPage((p) => p + 1)}>
              <ChevronDown className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

const GA4_TRAFFIC_COLS: TableColumn<RawGA4TrafficRow>[] = [
  { key: "date", label: "Date" },
  { key: "channelGroup", label: "Channel Group" },
  { key: "sourceMedium", label: "Source / Medium" },
  { key: "sessions", label: "Sessions", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "totalUsers", label: "Total Users", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "keyEvents", label: "Key Events", fmt: (v) => fmtNum(v as number), numeric: true },
];

const GA4_EVENTS_COLS: TableColumn<RawGA4EventRow>[] = [
  { key: "date", label: "Date" },
  { key: "eventName", label: "Event Name" },
  { key: "channelGroup", label: "Channel Group" },
  { key: "totalUsers", label: "Total Users", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "keyEvents", label: "Key Events", fmt: (v) => fmtNum(v as number), numeric: true },
];

type Fmt$ = (n: number | null | undefined) => string;

const buildGadsCols = (fmt$: Fmt$): TableColumn<RawGoogleAdsRow>[] => [
  { key: "date", label: "Date" },
  { key: "cost", label: "Cost", fmt: (v) => fmt$(v as number), numeric: true },
  { key: "impressions", label: "Impressions", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "clicks", label: "Clicks", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "ctr", label: "CTR", fmt: (v) => fmtPct(v as number), numeric: true },
  { key: "cpc", label: "CPC", fmt: (v) => fmt$(v as number), numeric: true },
  { key: "conversions", label: "Conversions", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "cpl", label: "Cost / Conv.", fmt: (v) => fmt$(v as number), numeric: true },
];

const buildMetaCols = (fmt$: Fmt$): TableColumn<RawMetaAdsRow>[] => [
  { key: "date", label: "Date" },
  { key: "spend", label: "Spend", fmt: (v) => fmt$(v as number), numeric: true },
  { key: "impressions", label: "Impressions", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "cpm", label: "CPM", fmt: (v) => fmt$(v as number), numeric: true },
  { key: "clicks", label: "Clicks", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "ctr", label: "CTR", fmt: (v) => fmtPct(v as number), numeric: true },
  { key: "cpc", label: "CPC", fmt: (v) => fmt$(v as number), numeric: true },
  { key: "leads", label: "Leads", fmt: (v) => fmtNum(v as number), numeric: true },
  { key: "cpl", label: "CPL", fmt: (v) => fmt$(v as number), numeric: true },
];

function rowsToCsv<T extends Record<string, unknown>>(cols: TableColumn<T>[], rows: T[]): string {
  const header = cols.map((c) => c.label).join(",");
  const body = rows.map((r) => cols.map((c) => {
    const v = r[c.key];
    const s = c.fmt ? c.fmt(v) : String(v ?? "");
    return s.includes(",") ? `"${s}"` : s;
  }).join(","));
  return [header, ...body].join("\n");
}

export default function ClientRawData() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const currency = useClientCurrency(clientId);
  const fmt$ = (n: number | null | undefined) => formatMoney(n, currency);
  const { getToken } = useAuth();
  const [tab, setTab] = useState<Tab>("ga4-traffic");
  const [period, setPeriod] = useState<PeriodMode>("thismonth");
  const [refreshKey, setRefreshKey] = useState(0);

  const periodParam = getPeriodParam(period);

  async function fetchRaw<T>(endpoint: string): Promise<RawDataResponse<T>> {
    const token = await getToken();
    const url = `/api/clients/${clientId}/raw/${endpoint}?period=${periodParam}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  const ga4TrafficQ = useQuery({ queryKey: ["raw", "ga4-traffic", clientId, period, refreshKey], queryFn: () => fetchRaw<RawGA4TrafficRow>("ga4-traffic"), enabled: !!clientId, retry: 0 });
  const ga4EventsQ = useQuery({ queryKey: ["raw", "ga4-events", clientId, period, refreshKey], queryFn: () => fetchRaw<RawGA4EventRow>("ga4-events"), enabled: !!clientId, retry: 0 });
  const gadsQ = useQuery({ queryKey: ["raw", "google-ads", clientId, period, refreshKey], queryFn: () => fetchRaw<RawGoogleAdsRow>("google-ads"), enabled: !!clientId, retry: 0 });
  const metaQ = useQuery({ queryKey: ["raw", "meta-ads", clientId, period, refreshKey], queryFn: () => fetchRaw<RawMetaAdsRow>("meta-ads"), enabled: !!clientId, retry: 0 });

  type AnyCol = TableColumn<Record<string, unknown>>;
  type AnyRow = Record<string, unknown>;
  type SlimQuery = { isLoading: boolean; isError: boolean };

  function adaptCols<T>(cols: TableColumn<T>[]): AnyCol[] {
    return cols as unknown as AnyCol[];
  }
  function adaptRows<T>(rows: T[] | undefined): AnyRow[] {
    return (rows ?? []) as unknown as AnyRow[];
  }

  const tabData: Record<Tab, { query: SlimQuery; cols: AnyCol[]; rows: AnyRow[] }> = {
    "ga4-traffic": { query: ga4TrafficQ, cols: adaptCols(GA4_TRAFFIC_COLS), rows: adaptRows(ga4TrafficQ.data?.rows) },
    "ga4-events": { query: ga4EventsQ, cols: adaptCols(GA4_EVENTS_COLS), rows: adaptRows(ga4EventsQ.data?.rows) },
    "google-ads": { query: gadsQ, cols: adaptCols(buildGadsCols(fmt$)), rows: adaptRows(gadsQ.data?.rows) },
    "meta-ads": { query: metaQ, cols: adaptCols(buildMetaCols(fmt$)), rows: adaptRows(metaQ.data?.rows) },
  };

  const { query, cols, rows } = tabData[tab];

  function handleExport() {
    const csv = rowsToCsv(cols, rows);
    downloadCsv(csv, `client-${clientId}-raw-${tab}-${period}.csv`);
  }

  return (
    <ClientLayout>
      <div className="p-6 max-w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Raw Data</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Row-level data from all connected platforms</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center rounded-md border border-border overflow-hidden bg-background">
              {(["thisweek", "thismonth", "last30"] as PeriodMode[]).map((m) => (
                <button key={m} onClick={() => setPeriod(m)}
                  className={cn("px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0",
                    period === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                  {m === "thisweek" ? "This Week" : m === "thismonth" ? "This Month" : "Last 30 Days"}
                </button>
              ))}
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setRefreshKey((k) => k + 1)} disabled={query.isLoading}>
              <RefreshCw className={cn("w-3.5 h-3.5", query.isLoading && "animate-spin")} />
            </Button>
          </div>
        </div>

        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="flex border-b border-border overflow-x-auto">
            {(["ga4-traffic", "ga4-events", "google-ads", "meta-ads"] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                data-testid={`tab-${t}`}
                className={cn(
                  "px-4 py-3 text-xs font-medium whitespace-nowrap border-r border-border last:border-0 transition-colors",
                  tab === t
                    ? "bg-primary/10 text-primary border-b-2 border-b-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>

          <DataTable
            columns={cols}
            rows={rows}
            isLoading={query.isLoading}
            error={query.isError}
            onExport={rows.length > 0 ? handleExport : undefined}
          />
        </div>
      </div>
    </ClientLayout>
  );
}
