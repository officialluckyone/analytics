import { useState } from "react";
import { useParams, Link } from "wouter";
import { useAuth } from "@clerk/react";
import { useQuery } from "@tanstack/react-query";
import { ClientLayout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Download, RefreshCw, WifiOff } from "lucide-react";
import { PeriodTable, type PeriodTableRowGroup } from "@/components/period-table";
import { downloadCsv } from "@/lib/export";
import { subDays, format, parseISO, eachDayOfInterval, startOfMonth, endOfMonth, addMonths } from "date-fns";
import type { RawGA4TrafficRow, RawGA4EventRow, RawGoogleAdsRow, RawMetaAdsRow, RawDataResponse } from "@/lib/extended-types";
import { cn } from "@/lib/utils";

type DailyMode = "last14" | "last30" | "thismonth" | "prevmonth" | "custom";

const MODE_LABELS: Record<DailyMode, string> = {
  last14: "Last 14 days",
  last30: "Last 30 days",
  thismonth: "This month",
  prevmonth: "Last month",
  custom: "Custom",
};

function getModeParams(mode: DailyMode, customStart: string, customEnd: string): { startDate: string; endDate: string } {
  const now = new Date();
  if (mode === "last14") {
    return { startDate: format(subDays(now, 13), "yyyy-MM-dd"), endDate: format(now, "yyyy-MM-dd") };
  }
  if (mode === "last30") {
    return { startDate: format(subDays(now, 29), "yyyy-MM-dd"), endDate: format(now, "yyyy-MM-dd") };
  }
  if (mode === "thismonth") {
    return { startDate: format(startOfMonth(now), "yyyy-MM-dd"), endDate: format(endOfMonth(now), "yyyy-MM-dd") };
  }
  if (mode === "custom") {
    return { startDate: customStart, endDate: customEnd };
  }
  const prev = addMonths(now, -1);
  return { startDate: format(startOfMonth(prev), "yyyy-MM-dd"), endDate: format(endOfMonth(prev), "yyyy-MM-dd") };
}

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
import { formatMoney, useClientCurrency, currencySymbol } from "@/lib/currency";
function fmtPct(n: number) { return n.toFixed(1) + "%"; }

export default function ClientDaily() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const currency = useClientCurrency(clientId);
  const fmt$ = (n: number) => formatMoney(n, currency);
  const { getToken } = useAuth();
  const [mode, setMode] = useState<DailyMode>("last14");
  const [refreshKey, setRefreshKey] = useState(0);
  const [convView, setConvView] = useState<"count" | "rate">("count");
  const [customStart, setCustomStart] = useState(() => format(subDays(new Date(), 29), "yyyy-MM-dd"));
  const [customEnd, setCustomEnd] = useState(() => format(new Date(), "yyyy-MM-dd"));

  const { startDate, endDate } = getModeParams(mode, customStart, customEnd);
  const periodParam = `custom&startDate=${startDate}&endDate=${endDate}`;

  async function fetchRaw<T>(endpoint: string): Promise<RawDataResponse<T>> {
    const token = await getToken();
    const url = `/api/clients/${clientId}/raw/${endpoint}?period=${periodParam}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  const ga4Query = useQuery({
    queryKey: ["raw", "ga4-traffic", clientId, startDate, endDate, refreshKey],
    queryFn: () => fetchRaw<RawGA4TrafficRow>("ga4-traffic"),
    enabled: !!clientId,
    retry: 0,
  });

  const ga4EventsQuery = useQuery({
    queryKey: ["raw", "ga4-events", clientId, startDate, endDate, refreshKey],
    queryFn: () => fetchRaw<RawGA4EventRow>("ga4-events"),
    enabled: !!clientId,
    retry: 0,
  });

  const gadsQuery = useQuery({
    queryKey: ["raw", "google-ads", clientId, startDate, endDate, refreshKey],
    queryFn: () => fetchRaw<RawGoogleAdsRow>("google-ads"),
    enabled: !!clientId,
    retry: 0,
  });

  const metaQuery = useQuery({
    queryKey: ["raw", "meta-ads", clientId, startDate, endDate, refreshKey],
    queryFn: () => fetchRaw<RawMetaAdsRow>("meta-ads"),
    enabled: !!clientId,
    retry: 0,
  });

  const isLoading = ga4Query.isLoading || gadsQuery.isLoading || metaQuery.isLoading || ga4EventsQuery.isLoading;
  const hasError = ga4Query.isError && gadsQuery.isError && metaQuery.isError;
  const isGadsNotConfigured = !gadsQuery.isLoading && gadsQuery.isError && (gadsQuery.error as Error)?.message === "HTTP 422";
  const isMetaNotConfigured = !metaQuery.isLoading && metaQuery.isError && (metaQuery.error as Error)?.message === "HTTP 422";

  const days = eachDayOfInterval({ start: parseISO(startDate), end: parseISO(endDate) });

  function getEventsByDate(date: string, eventName: string): number | null {
    const rows = (ga4EventsQuery.data?.rows ?? []).filter((r) => r.date === date && r.eventName === eventName);
    if (!rows.length) return null;
    return rows.reduce((a, r) => a + r.keyEvents, 0);
  }

  function getAllEventsCountByDate(date: string): number | null {
    const rows = (ga4EventsQuery.data?.rows ?? []).filter((r) => r.date === date);
    if (!rows.length) return null;
    return rows.reduce((a, r) => a + r.keyEvents, 0);
  }

  const allDailyEventNames = Array.from(new Set(
    (ga4EventsQuery.data?.rows ?? []).map((r) => r.eventName)
  )).sort();

  function sumGA4ByDate(date: string, field: keyof RawGA4TrafficRow): number {
    return (ga4Query.data?.rows ?? [])
      .filter((r) => r.date === date)
      .reduce((a, r) => a + (Number(r[field]) || 0), 0);
  }

  function getGadsByDate(date: string, field: keyof RawGoogleAdsRow): number | null {
    const rows = (gadsQuery.data?.rows ?? []).filter((r) => r.date === date);
    if (!rows.length) return null;
    return rows.reduce((a, r) => a + (Number(r[field]) || 0), 0);
  }

  function getMetaByDate(date: string, field: keyof RawMetaAdsRow): number | null {
    const rows = (metaQuery.data?.rows ?? []).filter((r) => r.date === date);
    if (!rows.length) return null;
    return rows.reduce((a, r) => a + (Number(r[field]) || 0), 0);
  }

  const sessions = days.map((d) => sumGA4ByDate(format(d, "yyyy-MM-dd"), "sessions"));
  const totalUsers = days.map((d) => sumGA4ByDate(format(d, "yyyy-MM-dd"), "totalUsers"));
  const keyEvents = days.map((d) => sumGA4ByDate(format(d, "yyyy-MM-dd"), "keyEvents"));

  const dailyConvRates = sessions.map((s, idx) => {
    const k = keyEvents[idx];
    if (s === null || s === 0 || k === null) return null;
    return ((k / s) * 100).toFixed(1) + "%";
  });

  const dailyPhoneCalls = days.map((d) => getEventsByDate(format(d, "yyyy-MM-dd"), "phone_call_click"));
  const dailyWebforms = days.map((d) => {
    const dateStr = format(d, "yyyy-MM-dd");
    const total = getAllEventsCountByDate(dateStr);
    const calls = getEventsByDate(dateStr, "phone_call_click");
    if (total === null && calls === null) return null;
    return Math.max(0, (total ?? 0) - (calls ?? 0));
  });
  const gadsSpend = days.map((d) => getGadsByDate(format(d, "yyyy-MM-dd"), "cost"));
  const gadsClicks = days.map((d) => getGadsByDate(format(d, "yyyy-MM-dd"), "clicks"));
  const gadsConv = days.map((d) => getGadsByDate(format(d, "yyyy-MM-dd"), "conversions"));
  const metaSpend = days.map((d) => getMetaByDate(format(d, "yyyy-MM-dd"), "spend"));
  const metaClicks = days.map((d) => getMetaByDate(format(d, "yyyy-MM-dd"), "clicks"));
  const metaLeads = days.map((d) => getMetaByDate(format(d, "yyyy-MM-dd"), "leads"));

  function sumArr(arr: (number | null)[]): number {
    let total = 0;
    for (const v of arr) if (v !== null) total += v;
    return total;
  }

  const rowGroups: PeriodTableRowGroup[] = [
    {
      key: "traffic", label: "Website Traffic", collapsible: true,
      headerValues: sessions.map((v) => fmtNum(v)),
      headerTotal: fmtNum(sumArr(sessions)),
      rows: [
        { key: "sessions", label: "Sessions", indent: true, bold: true, values: sessions.map(fmtNum), total: fmtNum(sumArr(sessions)) },
        { key: "totalUsers", label: "Total Users", indent: true, values: totalUsers.map(fmtNum), total: fmtNum(sumArr(totalUsers)) },
        { key: "events", label: "Key Events", indent: true, values: keyEvents.map(fmtNum), total: fmtNum(sumArr(keyEvents)) },
      ],
    },
    {
      key: "conversions", label: "Website Conversions", collapsible: true,
      headerValues: keyEvents.map((v) => fmtNum(v)),
      headerTotal: fmtNum(sumArr(keyEvents)),
      headerAction: (
        <div className="flex items-center rounded border border-border overflow-hidden bg-background ml-2">
          <button onClick={() => setConvView("count")} className={cn("px-2 py-0.5 text-[10px] font-medium transition-colors", convView === "count" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>Count</button>
          <button onClick={() => setConvView("rate")} className={cn("px-2 py-0.5 text-[10px] font-medium border-l border-border transition-colors", convView === "rate" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>Rate</button>
        </div>
      ),
      rows: convView === "rate" ? [
        { key: "conv_rate", label: "Conv. Rate (%)", indent: true, bold: true, values: dailyConvRates, total: null },
      ] : [
        { key: "key_events", label: "Key Events (total)", indent: true, bold: true, values: keyEvents.map(fmtNum), total: fmtNum(sumArr(keyEvents)) },
        { key: "phone_calls", label: "Phone Call Clicks", indent: true, values: dailyPhoneCalls.map((v) => v !== null ? fmtNum(v) : null), total: fmtNum(sumArr(dailyPhoneCalls)) },
        { key: "webforms", label: "Webform Submissions", indent: true, values: dailyWebforms.map((v) => v !== null ? fmtNum(v) : null), total: fmtNum(sumArr(dailyWebforms)) },
      ],
    },
    ...(allDailyEventNames.length > 0 ? [{
      key: "events_breakdown", label: "Conversions by Event", collapsible: true,
      headerValues: days.map(() => null as string | null),
      headerTotal: null as string | null,
      rows: allDailyEventNames.map((eventName) => {
        const vals = days.map((d) => getEventsByDate(format(d, "yyyy-MM-dd"), eventName));
        return {
          key: `evt_${eventName}`,
          label: eventName.replace(/_/g, " "),
          indent: true,
          values: vals.map((v) => v !== null ? fmtNum(v) : null),
          total: fmtNum(sumArr(vals)),
        };
      }),
    }] : []),
    {
      key: "google_ads", label: "Google Ads", collapsible: true,
      headerValues: gadsSpend.map((v) => v !== null ? fmt$(v) : null),
      headerTotal: isGadsNotConfigured ? null : fmt$(sumArr(gadsSpend)),
      headerAction: isGadsNotConfigured ? (
        <Link href={`/clients/${clientId}/settings`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors ml-2">
          <WifiOff className="w-3 h-3" />
          Not connected · Settings
        </Link>
      ) : undefined,
      rows: [
        { key: "gads_spend", label: `Spend (${currencySymbol(currency).trim()})`, indent: true, bold: true, values: gadsSpend.map((v) => v !== null ? fmt$(v) : null), total: isGadsNotConfigured ? null : fmt$(sumArr(gadsSpend)) },
        { key: "gads_clicks", label: "Clicks", indent: true, values: gadsClicks.map((v) => v !== null ? fmtNum(v) : null), total: isGadsNotConfigured ? null : fmtNum(sumArr(gadsClicks)) },
        { key: "gads_conv", label: "Conversions", indent: true, values: gadsConv.map((v) => v !== null ? fmtNum(v) : null), total: isGadsNotConfigured ? null : fmtNum(sumArr(gadsConv)) },
      ],
    },
    {
      key: "meta_ads", label: "Meta Ads", collapsible: true,
      headerValues: metaSpend.map((v) => v !== null ? fmt$(v) : null),
      headerTotal: isMetaNotConfigured ? null : fmt$(sumArr(metaSpend)),
      headerAction: isMetaNotConfigured ? (
        <Link href={`/clients/${clientId}/settings`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors ml-2">
          <WifiOff className="w-3 h-3" />
          Not connected · Settings
        </Link>
      ) : undefined,
      rows: [
        { key: "meta_spend", label: `Spend (${currencySymbol(currency).trim()})`, indent: true, bold: true, values: metaSpend.map((v) => v !== null ? fmt$(v) : null), total: isMetaNotConfigured ? null : fmt$(sumArr(metaSpend)) },
        { key: "meta_clicks", label: "Clicks", indent: true, values: metaClicks.map((v) => v !== null ? fmtNum(v) : null), total: isMetaNotConfigured ? null : fmtNum(sumArr(metaClicks)) },
        { key: "meta_leads", label: "Leads", indent: true, values: metaLeads.map((v) => v !== null ? fmtNum(v) : null), total: isMetaNotConfigured ? null : fmtNum(sumArr(metaLeads)) },
      ],
    },
  ];

  function handleExportCsv() {
    const headers = ["Metric", ...days.map((d) => format(d, "d MMM")), "Total"];
    const rows: string[][] = [];
    rowGroups.forEach((g) => {
      rows.push([g.label, ...Array(days.length).fill(""), ""]);
      g.rows.forEach((r) => {
        rows.push([r.label, ...r.values.map((v) => String(v ?? "")), String(r.total ?? "")]);
      });
    });
    const csv = [headers, ...rows].map((r) => r.join(",")).join("\n");
    downloadCsv(csv, `client-${clientId}-daily.csv`);
  }

  return (
    <ClientLayout>
      <div className="p-6 max-w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Daily</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Day-by-day performance breakdown</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center rounded-md border border-border overflow-hidden bg-background">
              {(["last14", "last30", "thismonth", "prevmonth", "custom"] as DailyMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0 ${mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
            {mode === "custom" && (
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
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setRefreshKey((k) => k + 1)} disabled={isLoading}>
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>

        {hasError && (
          <div className="bg-muted border border-border rounded-lg p-4 flex items-center gap-3 mb-4">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <p className="text-sm text-muted-foreground">Could not load daily data. Configure platform credentials to see daily breakdown.</p>
          </div>
        )}

        <PeriodTable
          periods={days.map((d) => ({ label: format(d, "d"), sublabel: format(d, "MMM") }))}
          rowGroups={rowGroups}
          isLoading={isLoading}
          onExportCsv={handleExportCsv}
        />
      </div>
    </ClientLayout>
  );
}
