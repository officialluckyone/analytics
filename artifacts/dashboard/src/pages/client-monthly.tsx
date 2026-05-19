import { useState } from "react";
import { useParams, Link } from "wouter";
import { useQueries } from "@tanstack/react-query";
import {
  getClientAnalytics,
  getClientGoogleAds,
  getClientMetaAds,
  getClientWebforms,
  getGetClientAnalyticsQueryKey,
  getGetClientGoogleAdsQueryKey,
  getGetClientMetaAdsQueryKey,
  getGetClientWebformsQueryKey,
} from "@workspace/api-client-react";
import type { GA4Data, GoogleAdsData, MetaAdsData, PlatformError, SheetsData } from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import { WifiOff } from "lucide-react";
import type { GA4DataExtended, GoogleAdsDataExtended } from "@/lib/extended-types";
import { ClientLayout } from "@/components/layout";
import { PeriodTable, type PeriodTableRowGroup } from "@/components/period-table";
import { addMonths, format, parseISO } from "date-fns";
import { downloadCsv } from "@/lib/export";
import { cn } from "@/lib/utils";

type MonthMode = "6m" | "12m" | "24m" | "custom";

const MODE_LABELS: Record<MonthMode, string> = {
  "6m": "6 Months",
  "12m": "12 Months",
  "24m": "24 Months",
  custom: "Custom",
};

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function fmtNum(n: number) { return n.toLocaleString("en-AU"); }
import { formatMoney, useClientCurrency, currencySymbol } from "@/lib/currency";
function fmtPct(n: number) { return n.toFixed(1) + "%"; }
function sumOrNull(vals: (number | null)[]): number | null {
  if (vals.every((v) => v === null)) return null;
  let total = 0;
  for (const v of vals) if (v !== null) total += v;
  return total;
}

function buildMonthSlots(mode: MonthMode, customStart: string, customEnd: string) {
  if (mode === "custom") {
    const start = parseISO(customStart + "-01");
    const end = parseISO(customEnd + "-01");
    const months: Date[] = [];
    let cur = start;
    while (cur <= end) {
      months.push(cur);
      cur = addMonths(cur, 1);
    }
    return months.map((m) => ({
      params: { period: "monthly" as const, month: format(m, "yyyy-MM") },
      label: format(m, "MMM"),
      sublabel: format(m, "yyyy"),
    }));
  }
  const count = mode === "6m" ? 6 : mode === "24m" ? 24 : 12;
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const m = addMonths(now, -(count - 1 - i));
    return {
      params: { period: "monthly" as const, month: format(m, "yyyy-MM") },
      label: format(m, "MMM"),
      sublabel: format(m, "yyyy"),
    };
  });
}

export default function ClientMonthly() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const currency = useClientCurrency(clientId);
  const fmt$ = (n: number) => formatMoney(n, currency);

  const [monthMode, setMonthMode] = useState<MonthMode>("12m");
  const [customStart, setCustomStart] = useState(() => format(addMonths(new Date(), -11), "yyyy-MM"));
  const [customEnd, setCustomEnd] = useState(() => format(new Date(), "yyyy-MM"));

  const slots = buildMonthSlots(monthMode, customStart, customEnd);
  const n = slots.length;

  const ga4Results = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientAnalyticsQueryKey(clientId, params),
      queryFn: () => getClientAnalytics(clientId, params),
      enabled: !!clientId, retry: 0,
    })),
  });

  const gadsResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientGoogleAdsQueryKey(clientId, params),
      queryFn: () => getClientGoogleAds(clientId, params),
      enabled: !!clientId, retry: 0,
    })),
  });

  const metaResults = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientMetaAdsQueryKey(clientId, params),
      queryFn: () => getClientMetaAds(clientId, params),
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
    const d = ga4Results[i]?.data;
    return d && !isPlatformError(d) ? d as GA4DataExtended : null;
  };
  const getGads = (i: number): GoogleAdsDataExtended | null => {
    const d = gadsResults[i]?.data;
    return d && !isPlatformError(d) ? d as GoogleAdsDataExtended : null;
  };
  const getMeta = (i: number): MetaAdsData | null => {
    const d = metaResults[i]?.data;
    return d && !isPlatformError(d) ? d as MetaAdsData : null;
  };
  const getWebforms = (i: number): SheetsData | null => {
    const d = webformsResults[i]?.data;
    return d && !isPlatformError(d) ? d as SheetsData : null;
  };

  const [convView, setConvView] = useState<"count" | "rate">("count");

  const sessions = slots.map((_, i) => getGA4(i)?.sessions ?? null);
  const activeUsers = slots.map((_, i) => getGA4(i)?.activeUsers ?? null);
  const conversions = slots.map((_, i) => getGA4(i)?.conversions ?? null);
  const convRates = slots.map((_, i) => {
    const ga4 = getGA4(i);
    return ga4 ? fmtPct(ga4.conversionRate) : null;
  });
  const phoneCalls = slots.map((_, i) => getGA4(i)?.phoneCalls ?? null);

  const allEventNames = Array.from(new Set(
    slots.flatMap((_, i) => (getGA4(i)?.conversionsByEvent ?? []).map((e: { eventName: string }) => e.eventName))
  )).filter((name) => name !== "phone_call_click").sort();

  const allChannelNames = Array.from(new Set(
    slots.flatMap((_, i) => getGA4(i)?.dailyByChannel?.map((c) => c.channel) ?? [])
  )).sort();

  const webformsCount = slots.map((_, i) => getWebforms(i)?.total ?? null);
  const allFormNames = Array.from(new Set(
    slots.flatMap((_, i) => getWebforms(i)?.submissions?.map((s) => s.formName) ?? [])
  )).sort();

  const isGadsNotConfigured = !isLoading && gadsResults.some((r) => r.isError && (r.error as ApiError)?.status === 422);
  const isMetaNotConfigured = !isLoading && metaResults.some((r) => r.isError && (r.error as ApiError)?.status === 422);

  const gadsSpend = slots.map((_, i) => getGads(i)?.spendUsd ?? null);
  const gadsClicks = slots.map((_, i) => getGads(i)?.clicks ?? null);
  const gadsImpressions = slots.map((_, i) => getGads(i)?.impressions ?? null);
  const gadsCtr = slots.map((_, i) => { const g = getGads(i); return g ? fmtPct(g.ctr) : null; });
  const gadsCpc = slots.map((_, i) => { const g = getGads(i); return g ? fmt$(g.cpc) : null; });
  const gadsCampaigns = slots.map((_, i) => getGads(i)?.campaigns ?? null);
  const gadsConversions = slots.map((_, i) => getGads(i)?.conversions ?? null);
  const gadsConvRate = slots.map((_, i) => { const g = getGads(i); return g?.conversionRate != null ? fmtPct(g.conversionRate) : null; });
  const gadsCpl = slots.map((_, i) => { const g = getGads(i); return g?.cpl != null ? fmt$(g.cpl) : null; });

  const metaSpend = slots.map((_, i) => getMeta(i)?.spendUsd ?? null);
  const metaImpressions = slots.map((_, i) => getMeta(i)?.impressions ?? null);
  const metaReach = slots.map((_, i) => getMeta(i)?.reach ?? null);
  const metaClicks = slots.map((_, i) => getMeta(i)?.clicks ?? null);
  const metaCtr = slots.map((_, i) => { const m = getMeta(i); return m ? fmtPct(m.ctr) : null; });
  const metaCpc = slots.map((_, i) => { const m = getMeta(i); return m ? fmt$(m.cpc) : null; });
  const metaCpm = slots.map((_, i) => { const m = getMeta(i); return m ? fmt$(m.cpm) : null; });

  function makeTotal(nums: (number | null)[]): string | null {
    const s = sumOrNull(nums);
    return s !== null ? fmtNum(s) : null;
  }
  function makeTotalDollars(nums: (number | null)[]): string | null {
    const s = sumOrNull(nums);
    return s !== null ? fmt$(s) : null;
  }
  function formatValues(nums: (number | null)[], formatter = fmtNum): (string | null)[] {
    return nums.map((v) => v !== null ? formatter(v) : null);
  }

  const rowGroups: PeriodTableRowGroup[] = [
    {
      key: "traffic",
      label: "Website Traffic",
      collapsible: true,
      headerValues: sessions.map((v) => v !== null ? fmtNum(v) : null),
      headerTotal: makeTotal(sessions),
      rows: [
        { key: "sessions", label: "Sessions", indent: true, bold: true, values: formatValues(sessions), total: makeTotal(sessions) },
        { key: "users", label: "Active Users", indent: true, values: formatValues(activeUsers), total: makeTotal(activeUsers) },
        ...allChannelNames.map((ch) => {
          const vals = slots.map((_, i) => {
            const rows = (getGA4(i)?.dailyByChannel ?? []).filter((c) => c.channel === ch);
            return rows.length ? rows.reduce((sum, c) => sum + c.sessions, 0) : null;
          });
          return { key: `ch_${ch}`, label: ch, indent: true, values: formatValues(vals), total: makeTotal(vals) };
        }),
      ],
    },
    {
      key: "conversions",
      label: "Website Conversions",
      collapsible: true,
      headerValues: conversions.map((v) => v !== null ? fmtNum(v) : null),
      headerTotal: makeTotal(conversions),
      headerAction: (
        <div className="flex items-center rounded border border-border overflow-hidden bg-background ml-2">
          <button onClick={() => setConvView("count")} className={cn("px-2 py-0.5 text-[10px] font-medium transition-colors", convView === "count" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>Count</button>
          <button onClick={() => setConvView("rate")} className={cn("px-2 py-0.5 text-[10px] font-medium border-l border-border transition-colors", convView === "rate" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>Rate</button>
        </div>
      ),
      rows: convView === "rate" ? [
        { key: "conv_rate", label: "Conv. Rate (%)", indent: true, bold: true, values: convRates, total: null },
      ] : [
        { key: "conversions", label: "Conversions (count)", indent: true, bold: true, values: formatValues(conversions), total: makeTotal(conversions) },
        { key: "phone_calls", label: "Phone Call Clicks", indent: true, values: formatValues(phoneCalls), total: makeTotal(phoneCalls) },
        ...allEventNames.map((eventName) => {
          const vals = slots.map((_, i) =>
            (getGA4(i)?.conversionsByEvent ?? []).find((e: { eventName: string; count: number }) => e.eventName === eventName)?.count ?? null
          );
          const labelForEvent = (getGA4(0)?.conversionsByEvent ?? []).find((e: { eventName: string; label: string }) => e.eventName === eventName)?.label ?? eventName.replace(/_/g, " ");
          return { key: `evt_${eventName}`, label: labelForEvent, indent: true, values: formatValues(vals), total: makeTotal(vals) };
        }),
      ],
    },
    {
      key: "webforms",
      label: "Webforms",
      collapsible: true,
      headerValues: webformsCount.map((v) => v !== null ? fmtNum(v) : null),
      headerTotal: makeTotal(webformsCount),
      rows: [
        { key: "submissions", label: "Total Submissions", indent: true, bold: true, values: formatValues(webformsCount), total: makeTotal(webformsCount) },
        ...allFormNames.map((name) => {
          const vals = slots.map((_, i) => {
            const wf = getWebforms(i);
            if (!wf) return null;
            return wf.submissions.filter((s) => s.formName === name).length;
          });
          return { key: `form_${name}`, label: name, indent: true, values: formatValues(vals), total: makeTotal(vals) };
        }),
      ],
    },
    {
      key: "google_ads",
      label: "Google Ads",
      collapsible: true,
      headerValues: gadsSpend.map((v) => v !== null ? fmt$(v) : null),
      headerTotal: isGadsNotConfigured ? null : makeTotalDollars(gadsSpend),
      headerAction: isGadsNotConfigured ? (
        <Link href={`/clients/${clientId}/settings`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors ml-2">
          <WifiOff className="w-3 h-3" />
          Not connected · Settings
        </Link>
      ) : undefined,
      rows: [
        { key: "gads_spend", label: `Spend (${currencySymbol(currency).trim()})`, indent: true, bold: true, values: gadsSpend.map((v) => v !== null ? fmt$(v) : null), total: makeTotalDollars(gadsSpend) },
        { key: "gads_clicks", label: "Clicks", indent: true, values: formatValues(gadsClicks), total: makeTotal(gadsClicks) },
        { key: "gads_impressions", label: "Impressions", indent: true, values: formatValues(gadsImpressions), total: makeTotal(gadsImpressions) },
        { key: "gads_ctr", label: "CTR", indent: true, values: gadsCtr, total: null },
        { key: "gads_cpc", label: `CPC (${currencySymbol(currency).trim()})`, indent: true, values: gadsCpc, total: null },
        { key: "gads_conversions", label: "Conversions", indent: true, values: formatValues(gadsConversions), total: makeTotal(gadsConversions) },
        { key: "gads_conv_rate", label: "Conv. Rate (%)", indent: true, values: gadsConvRate, total: null },
        { key: "gads_cpl", label: `CPL (${currencySymbol(currency).trim()})`, indent: true, values: gadsCpl, total: null },
        { key: "gads_campaigns", label: "Campaigns", indent: true, values: formatValues(gadsCampaigns), total: null },
      ],
    },
    {
      key: "meta_ads",
      label: "Meta Ads",
      collapsible: true,
      headerValues: metaSpend.map((v) => v !== null ? fmt$(v) : null),
      headerTotal: isMetaNotConfigured ? null : makeTotalDollars(metaSpend),
      headerAction: isMetaNotConfigured ? (
        <Link href={`/clients/${clientId}/settings`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors ml-2">
          <WifiOff className="w-3 h-3" />
          Not connected · Settings
        </Link>
      ) : undefined,
      rows: [
        { key: "meta_spend", label: `Spend (${currencySymbol(currency).trim()})`, indent: true, bold: true, values: metaSpend.map((v) => v !== null ? fmt$(v) : null), total: makeTotalDollars(metaSpend) },
        { key: "meta_impressions", label: "Impressions", indent: true, values: formatValues(metaImpressions), total: makeTotal(metaImpressions) },
        { key: "meta_reach", label: "Reach", indent: true, values: formatValues(metaReach), total: makeTotal(metaReach) },
        { key: "meta_clicks", label: "Clicks", indent: true, values: formatValues(metaClicks), total: makeTotal(metaClicks) },
        { key: "meta_ctr", label: "CTR", indent: true, values: metaCtr, total: null },
        { key: "meta_cpc", label: `CPC (${currencySymbol(currency).trim()})`, indent: true, values: metaCpc, total: null },
        { key: "meta_cpm", label: `CPM (${currencySymbol(currency).trim()})`, indent: true, values: metaCpm, total: null },
      ],
    },
  ];

  function handleExportCsv() {
    const headers = ["Metric", ...slots.map((s) => s.label + " " + s.sublabel), "Total"];
    const rows: string[][] = [];
    rowGroups.forEach((g) => {
      rows.push([g.label, ...Array(n).fill(""), ""]);
      g.rows.forEach((r) => {
        rows.push([r.label, ...r.values.map((v) => String(v ?? "")), String(r.total ?? "")]);
      });
    });
    const csv = [headers, ...rows].map((r) => r.join(",")).join("\n");
    downloadCsv(csv, `client-${clientId}-monthly.csv`);
  }

  const subtitle = monthMode === "custom"
    ? `${customStart} – ${customEnd}`
    : `Last ${MODE_LABELS[monthMode].toLowerCase()} of performance data`;

  return (
    <ClientLayout>
      <div className="p-6 max-w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Monthly</h1>
            <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center rounded-md border border-border overflow-hidden bg-background">
              {(["6m", "12m", "24m", "custom"] as MonthMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMonthMode(m)}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0",
                    monthMode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                  )}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
            {monthMode === "custom" && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="month"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                />
                <span className="text-muted-foreground">–</span>
                <input
                  type="month"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                />
              </div>
            )}
          </div>
        </div>
        <PeriodTable
          periods={slots.map((s) => ({ label: s.label, sublabel: s.sublabel }))}
          rowGroups={rowGroups}
          isLoading={isLoading}
          onExportCsv={handleExportCsv}
        />
      </div>
    </ClientLayout>
  );
}
