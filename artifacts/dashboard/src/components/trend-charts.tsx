import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  getClientAnalytics,
  getClientGoogleAds,
  getClientMetaAds,
  getGetClientAnalyticsQueryKey,
  getGetClientGoogleAdsQueryKey,
  getGetClientMetaAdsQueryKey,
} from "@workspace/api-client-react";
import type { GA4Data, GoogleAdsData, MetaAdsData, PlatformError } from "@workspace/api-client-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { addWeeks, addMonths, startOfWeek, format, parseISO } from "date-fns";
import type { PeriodMode } from "@/lib/period";
import { formatMoney } from "@/lib/currency";

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

/** Generate the last N period parameter sets ending at (and including) the anchor period. */
function buildPeriodSlots(mode: PeriodMode, anchor: string, count: number) {
  const anchorDate = parseISO(anchor);
  return Array.from({ length: count }, (_, i) => {
    if (mode === "weekly") {
      const weekStart = startOfWeek(addWeeks(anchorDate, -(count - 1 - i)), { weekStartsOn: 1 });
      return {
        params: { period: "weekly" as const, date: format(weekStart, "yyyy-MM-dd") },
        label: format(weekStart, "d MMM"),
      };
    }
    const m = addMonths(anchorDate, -(count - 1 - i));
    return {
      params: { period: "monthly" as const, month: format(m, "yyyy-MM") },
      label: format(m, "MMM yy"),
    };
  });
}

interface TrendProps {
  clientId: number;
  mode: PeriodMode;
  anchor: string;
  currency?: string;
}

const SERIES_COUNT = 8; // weeks, or 6 for months
const MONTHS_COUNT = 6;

// ─── GA4 Trend ────────────────────────────────────────────────────────────────

export function GA4TrendChart({ clientId, mode, anchor }: TrendProps) {
  const count = mode === "weekly" ? SERIES_COUNT : MONTHS_COUNT;
  const slots = buildPeriodSlots(mode, anchor, count);

  const results = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientAnalyticsQueryKey(clientId, params),
      queryFn: () => getClientAnalytics(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const allDone = results.every((r) => !r.isLoading);

  const chartData = slots.map(({ label }, i) => {
    const d = results[i].data;
    if (!d || isPlatformError(d)) return { label, sessions: null, conversions: null };
    const ga4 = d as GA4Data;
    return { label, sessions: ga4.sessions, conversions: ga4.conversions };
  });

  const hasData = chartData.some((d) => d.sessions !== null);

  if (!allDone) return <Skeleton className="h-48 w-full rounded-md" />;

  if (!hasData) {
    return (
      <div className="h-32 flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
        No trend data available.
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
        Sessions &amp; conversions — last {count} {mode === "weekly" ? "weeks" : "months"}
      </p>
      <ResponsiveContainer width="100%" height={200}>
        <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="ga4GradSessions" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="hsl(217,91%,60%)" stopOpacity={0.2} />
              <stop offset="95%" stopColor="hsl(217,91%,60%)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="ga4GradConversions" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="hsl(142,71%,45%)" stopOpacity={0.2} />
              <stop offset="95%" stopColor="hsl(142,71%,45%)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Area type="monotone" dataKey="sessions" name="Sessions" stroke="hsl(217,91%,60%)" strokeWidth={2} fill="url(#ga4GradSessions)" connectNulls />
          <Area type="monotone" dataKey="conversions" name="Conversions" stroke="hsl(142,71%,45%)" strokeWidth={2} fill="url(#ga4GradConversions)" connectNulls />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── Google Ads Trend ─────────────────────────────────────────────────────────

export function GoogleAdsTrendChart({ clientId, mode, anchor, currency }: TrendProps) {
  const count = mode === "weekly" ? SERIES_COUNT : MONTHS_COUNT;
  const slots = buildPeriodSlots(mode, anchor, count);

  const results = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientGoogleAdsQueryKey(clientId, params),
      queryFn: () => getClientGoogleAds(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const allDone = results.every((r) => !r.isLoading);

  const chartData = slots.map(({ label }, i) => {
    const d = results[i].data;
    if (!d || isPlatformError(d)) return { label, spend: null, clicks: null };
    const ads = d as GoogleAdsData;
    return { label, spend: ads.spendUsd, clicks: ads.clicks };
  });

  const hasData = chartData.some((d) => d.spend !== null);

  if (!allDone) return <Skeleton className="h-40 w-full rounded-md" />;

  if (!hasData) {
    return (
      <div className="h-28 flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
        No trend data available.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5 pt-5 border-t border-border">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Spend over time ($) — last {count} {mode === "weekly" ? "weeks" : "months"}
        </p>
        <ResponsiveContainer width="100%" height={160}>
          <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="gadsGradSpend" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(217,91%,60%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(217,91%,60%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip formatter={(v: number) => formatMoney(v, currency)} />
            <Area type="monotone" dataKey="spend" name="Spend" stroke="hsl(217,91%,60%)" strokeWidth={2} fill="url(#gadsGradSpend)" connectNulls />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Clicks over time — last {count} {mode === "weekly" ? "weeks" : "months"}
        </p>
        <ResponsiveContainer width="100%" height={160}>
          <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="gadsGradClicks" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(38,92%,50%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(38,92%,50%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Area type="monotone" dataKey="clicks" name="Clicks" stroke="hsl(38,92%,50%)" strokeWidth={2} fill="url(#gadsGradClicks)" connectNulls />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ─── Combined Trends Section ──────────────────────────────────────────────────
//
// A unified multi-metric area chart covering sessions, conversions, and total
// ad spend (Google Ads + Meta Ads). Includes its own Weekly/Monthly toggle so
// it can be browsed independently of the per-period summary view.

const COMBINED_COLORS = {
  sessions: "hsl(217,91%,60%)",
  conversions: "hsl(142,71%,45%)",
  adSpend: "hsl(38,92%,50%)",
};

export function CombinedTrendsSection({ clientId, anchor, currency }: { clientId: number; anchor: string; currency?: string }) {
  const [mode, setMode] = useState<PeriodMode>("weekly");
  const count = mode === "weekly" ? 12 : 6;
  const slots = buildPeriodSlots(mode, anchor, count);

  // Flat query list: [ga4_0..ga4_n, gads_0..gads_n, meta_0..meta_n]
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

  const allLoading =
    ga4Results.some((r) => r.isLoading) ||
    gadsResults.some((r) => r.isLoading) ||
    metaResults.some((r) => r.isLoading);

  const chartData = slots.map(({ label }, i) => {
    const ga4Raw = ga4Results[i].data;
    const gadsRaw = gadsResults[i].data;
    const metaRaw = metaResults[i].data;

    const ga4 = ga4Raw && !isPlatformError(ga4Raw) ? (ga4Raw as GA4Data) : null;
    const gads = gadsRaw && !isPlatformError(gadsRaw) ? (gadsRaw as GoogleAdsData) : null;
    const meta = metaRaw && !isPlatformError(metaRaw) ? (metaRaw as MetaAdsData) : null;

    return {
      label,
      sessions: ga4 ? ga4.sessions : null,
      conversions: ga4 ? ga4.conversions : null,
      adSpend:
        gads || meta
          ? parseFloat(((gads?.spendUsd ?? 0) + (meta?.spendUsd ?? 0)).toFixed(2))
          : null,
    };
  });

  const hasAnyData = chartData.some(
    (d) => d.sessions !== null || d.conversions !== null || d.adSpend !== null,
  );

  return (
    <section
      className="bg-card border border-border rounded-lg p-5"
      data-testid="section-trends"
    >
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Trends</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Sessions, conversions &amp; ad spend — last {count}{" "}
            {mode === "weekly" ? "weeks" : "months"}
          </p>
        </div>
        <div className="flex items-center gap-1 bg-muted rounded-md p-0.5">
          <Button
            variant={mode === "weekly" ? "default" : "ghost"}
            size="sm"
            className="h-6 px-2.5 text-xs"
            onClick={() => setMode("weekly")}
            data-testid="trends-toggle-weekly"
          >
            Weekly
          </Button>
          <Button
            variant={mode === "monthly" ? "default" : "ghost"}
            size="sm"
            className="h-6 px-2.5 text-xs"
            onClick={() => setMode("monthly")}
            data-testid="trends-toggle-monthly"
          >
            Monthly
          </Button>
        </div>
      </div>

      {allLoading && (
        <div className="space-y-3">
          <Skeleton className="h-56 w-full rounded-md" />
          <Skeleton className="h-40 w-full rounded-md" />
        </div>
      )}

      {!allLoading && !hasAnyData && (
        <div className="h-40 flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
          No trend data available. Configure platform credentials to see historical trends.
        </div>
      )}

      {!allLoading && hasAnyData && (
        <div className="space-y-6">
          {/* Sessions & Conversions chart */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
              Traffic &amp; conversions
            </p>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="combinedGradSessions" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={COMBINED_COLORS.sessions} stopOpacity={0.18} />
                    <stop offset="95%" stopColor={COMBINED_COLORS.sessions} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="combinedGradConversions" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={COMBINED_COLORS.conversions} stopOpacity={0.18} />
                    <stop offset="95%" stopColor={COMBINED_COLORS.conversions} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  type="monotone"
                  dataKey="sessions"
                  name="Sessions"
                  stroke={COMBINED_COLORS.sessions}
                  strokeWidth={2}
                  fill="url(#combinedGradSessions)"
                  connectNulls
                />
                <Area
                  type="monotone"
                  dataKey="conversions"
                  name="Conversions"
                  stroke={COMBINED_COLORS.conversions}
                  strokeWidth={2}
                  fill="url(#combinedGradConversions)"
                  connectNulls
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* Ad Spend chart */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
              Total ad spend (Google + Meta)
            </p>
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="combinedGradSpend" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={COMBINED_COLORS.adSpend} stopOpacity={0.18} />
                    <stop offset="95%" stopColor={COMBINED_COLORS.adSpend} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip formatter={(v: number) => formatMoney(v, currency)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  type="monotone"
                  dataKey="adSpend"
                  name="Ad Spend ($)"
                  stroke={COMBINED_COLORS.adSpend}
                  strokeWidth={2}
                  fill="url(#combinedGradSpend)"
                  connectNulls
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}

// ─── Meta Ads Trend ───────────────────────────────────────────────────────────

export function MetaAdsTrendChart({ clientId, mode, anchor, currency }: TrendProps) {
  const count = mode === "weekly" ? SERIES_COUNT : MONTHS_COUNT;
  const slots = buildPeriodSlots(mode, anchor, count);

  const results = useQueries({
    queries: slots.map(({ params }) => ({
      queryKey: getGetClientMetaAdsQueryKey(clientId, params),
      queryFn: () => getClientMetaAds(clientId, params),
      enabled: !!clientId,
      retry: 0,
    })),
  });

  const allDone = results.every((r) => !r.isLoading);

  const chartData = slots.map(({ label }, i) => {
    const d = results[i].data;
    if (!d || isPlatformError(d)) return { label, spend: null, clicks: null };
    const meta = d as MetaAdsData;
    return { label, spend: meta.spendUsd, clicks: meta.clicks };
  });

  const hasData = chartData.some((d) => d.spend !== null);

  if (!allDone) return <Skeleton className="h-40 w-full rounded-md" />;

  if (!hasData) {
    return (
      <div className="h-28 flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
        No trend data available.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5 pt-5 border-t border-border">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Spend over time ($) — last {count} {mode === "weekly" ? "weeks" : "months"}
        </p>
        <ResponsiveContainer width="100%" height={160}>
          <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="metaGradSpend" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(199,89%,48%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(199,89%,48%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip formatter={(v: number) => formatMoney(v, currency)} />
            <Area type="monotone" dataKey="spend" name="Spend" stroke="hsl(199,89%,48%)" strokeWidth={2} fill="url(#metaGradSpend)" connectNulls />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Clicks over time — last {count} {mode === "weekly" ? "weeks" : "months"}
        </p>
        <ResponsiveContainer width="100%" height={160}>
          <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="metaGradClicks" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(286,65%,52%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(286,65%,52%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Area type="monotone" dataKey="clicks" name="Clicks" stroke="hsl(286,65%,52%)" strokeWidth={2} fill="url(#metaGradClicks)" connectNulls />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
