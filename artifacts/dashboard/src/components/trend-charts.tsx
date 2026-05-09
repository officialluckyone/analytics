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
import { addWeeks, addMonths, startOfWeek, format, parseISO } from "date-fns";
import type { PeriodMode } from "@/lib/period";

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
              <stop offset="5%" stopColor="hsl(230,60%,40%)" stopOpacity={0.2} />
              <stop offset="95%" stopColor="hsl(230,60%,40%)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="ga4GradConversions" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="hsl(160,84%,39%)" stopOpacity={0.2} />
              <stop offset="95%" stopColor="hsl(160,84%,39%)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Area type="monotone" dataKey="sessions" name="Sessions" stroke="hsl(230,60%,40%)" strokeWidth={2} fill="url(#ga4GradSessions)" connectNulls />
          <Area type="monotone" dataKey="conversions" name="Conversions" stroke="hsl(160,84%,39%)" strokeWidth={2} fill="url(#ga4GradConversions)" connectNulls />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── Google Ads Trend ─────────────────────────────────────────────────────────

export function GoogleAdsTrendChart({ clientId, mode, anchor }: TrendProps) {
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
                <stop offset="5%" stopColor="hsl(230,60%,40%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(230,60%,40%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip formatter={(v: number) => `$${v.toFixed(2)}`} />
            <Area type="monotone" dataKey="spend" name="Spend" stroke="hsl(230,60%,40%)" strokeWidth={2} fill="url(#gadsGradSpend)" connectNulls />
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
                <stop offset="5%" stopColor="hsl(31,90%,56%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(31,90%,56%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Area type="monotone" dataKey="clicks" name="Clicks" stroke="hsl(31,90%,56%)" strokeWidth={2} fill="url(#gadsGradClicks)" connectNulls />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ─── Meta Ads Trend ───────────────────────────────────────────────────────────

export function MetaAdsTrendChart({ clientId, mode, anchor }: TrendProps) {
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
            <Tooltip formatter={(v: number) => `$${v.toFixed(2)}`} />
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
