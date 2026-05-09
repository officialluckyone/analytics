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
import {
  addWeeks,
  addMonths,
  startOfWeek,
  format,
  parseISO,
} from "date-fns";
import type { PeriodMode } from "@/lib/period";

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

/** Generate the last N period param sets ending at anchorDate */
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

interface TrendChartsProps {
  clientId: number;
  mode: PeriodMode;
  anchor: string;
}

export function GA4TrendChart({ clientId, mode, anchor }: TrendChartsProps) {
  const count = mode === "weekly" ? 8 : 6;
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
    const r = results[i];
    const d = r.data;
    if (!d || isPlatformError(d)) {
      return { label, sessions: null, conversions: null };
    }
    const ga4 = d as GA4Data;
    return { label, sessions: ga4.sessions, conversions: ga4.conversions };
  });

  const hasData = chartData.some((d) => d.sessions !== null);

  if (!allDone) {
    return <Skeleton className="h-48 w-full rounded-md" />;
  }

  if (!hasData) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-muted-foreground border border-dashed border-border rounded-md">
        No trend data available for this period range.
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
        Sessions &amp; conversions over time ({mode === "weekly" ? "last 8 weeks" : "last 6 months"})
      </p>
      <ResponsiveContainer width="100%" height={200}>
        <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="gradSessions" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="hsl(230,60%,40%)" stopOpacity={0.2} />
              <stop offset="95%" stopColor="hsl(230,60%,40%)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gradConversions" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="hsl(160,84%,39%)" stopOpacity={0.2} />
              <stop offset="95%" stopColor="hsl(160,84%,39%)" stopOpacity={0} />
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
            stroke="hsl(230,60%,40%)"
            strokeWidth={2}
            fill="url(#gradSessions)"
            connectNulls
          />
          <Area
            type="monotone"
            dataKey="conversions"
            name="Conversions"
            stroke="hsl(160,84%,39%)"
            strokeWidth={2}
            fill="url(#gradConversions)"
            connectNulls
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AdsTrendChart({ clientId, mode, anchor }: TrendChartsProps) {
  const count = mode === "weekly" ? 8 : 6;
  const slots = buildPeriodSlots(mode, anchor, count);

  const googleResults = useQueries({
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

  const allDone =
    googleResults.every((r) => !r.isLoading) &&
    metaResults.every((r) => !r.isLoading);

  const chartData = slots.map(({ label }, i) => {
    const gd = googleResults[i].data;
    const md = metaResults[i].data;

    const googleSpend =
      gd && !isPlatformError(gd) ? (gd as GoogleAdsData).spendUsd : null;
    const metaSpend =
      md && !isPlatformError(md) ? (md as MetaAdsData).spendUsd : null;
    const googleClicks =
      gd && !isPlatformError(gd) ? (gd as GoogleAdsData).clicks : null;
    const metaClicks =
      md && !isPlatformError(md) ? (md as MetaAdsData).clicks : null;

    return {
      label,
      googleSpend,
      metaSpend,
      googleClicks,
      metaClicks,
    };
  });

  const hasData = chartData.some(
    (d) =>
      d.googleSpend !== null ||
      d.metaSpend !== null ||
      d.googleClicks !== null ||
      d.metaClicks !== null,
  );

  if (!allDone) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Skeleton className="h-48 w-full rounded-md" />
        <Skeleton className="h-48 w-full rounded-md" />
      </div>
    );
  }

  if (!hasData) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-muted-foreground border border-dashed border-border rounded-md">
        No ad spend trend data available.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
          Ad spend over time ($)
        </p>
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="gradGoogleSpend" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(230,60%,40%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(230,60%,40%)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gradMetaSpend" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(199,89%,48%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(199,89%,48%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip formatter={(v: number) => `$${v.toFixed(2)}`} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Area
              type="monotone"
              dataKey="googleSpend"
              name="Google Ads"
              stroke="hsl(230,60%,40%)"
              strokeWidth={2}
              fill="url(#gradGoogleSpend)"
              connectNulls
            />
            <Area
              type="monotone"
              dataKey="metaSpend"
              name="Meta Ads"
              stroke="hsl(199,89%,48%)"
              strokeWidth={2}
              fill="url(#gradMetaSpend)"
              connectNulls
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
          Ad clicks over time
        </p>
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={chartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="gradGoogleClicks" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(31,90%,56%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(31,90%,56%)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gradMetaClicks" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(286,65%,52%)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="hsl(286,65%,52%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Area
              type="monotone"
              dataKey="googleClicks"
              name="Google Ads"
              stroke="hsl(31,90%,56%)"
              strokeWidth={2}
              fill="url(#gradGoogleClicks)"
              connectNulls
            />
            <Area
              type="monotone"
              dataKey="metaClicks"
              name="Meta Ads"
              stroke="hsl(286,65%,52%)"
              strokeWidth={2}
              fill="url(#gradMetaClicks)"
              connectNulls
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
