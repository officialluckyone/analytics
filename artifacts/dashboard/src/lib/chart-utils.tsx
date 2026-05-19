import { addWeeks, addMonths, startOfWeek, format } from "date-fns";
import type { ReactNode } from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from "recharts";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

export type OverviewMode = "4w" | "12w" | "6m" | "12m" | "custom";

export const MODE_CONFIG: Record<Exclude<OverviewMode, "custom">, { count: number; periodMode: "weekly" | "monthly"; label: string }> = {
  "4w": { count: 4, periodMode: "weekly", label: "4 Weeks" },
  "12w": { count: 12, periodMode: "weekly", label: "12 Weeks" },
  "6m": { count: 6, periodMode: "monthly", label: "6 Months" },
  "12m": { count: 12, periodMode: "monthly", label: "12 Months" },
};

export const CHART_COLORS = {
  sessions: "hsl(217,91%,60%)",
  conversions: "hsl(142,71%,45%)",
  googleAds: "hsl(38,92%,50%)",
  metaAds: "hsl(199,89%,48%)",
  cpl: "hsl(286,65%,52%)",
  webforms: "hsl(173,80%,40%)",
  phone: "hsl(330,81%,60%)",
};

export const CHANNEL_COLORS = [
  "hsl(217,91%,60%)", "hsl(142,71%,45%)", "hsl(38,92%,50%)",
  "hsl(199,89%,48%)", "hsl(286,65%,52%)", "hsl(0,72%,51%)", "hsl(330,81%,60%)",
];

export function buildSlots(mode: Exclude<OverviewMode, "custom">) {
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

export function niceMax(values: (number | null | undefined)[]): number {
  const nums = values.filter((v): v is number => v != null && isFinite(v));
  if (!nums.length) return 10;
  const max = Math.max(...nums);
  if (max === 0) return 10;
  const padded = max * 1.25;
  const magnitude = Math.pow(10, Math.floor(Math.log10(padded)));
  return Math.ceil(padded / magnitude) * magnitude;
}

export function RotatedTick({ x = 0, y = 0, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={4} textAnchor="end" fill="hsl(215,16%,47%)" fontSize={10} transform="rotate(-45)">
        {payload?.value}
      </text>
    </g>
  );
}

export function PeriodSelector({
  mode, setMode, customStart, setCustomStart, customEnd, setCustomEnd,
}: {
  mode: OverviewMode;
  setMode: (m: OverviewMode) => void;
  customStart: string;
  setCustomStart: (s: string) => void;
  customEnd: string;
  setCustomEnd: (s: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <div className="inline-flex items-center gap-0.5 rounded-full border border-border bg-muted/50 p-1 shadow-sm">
        {(["4w", "12w", "6m", "12m", "custom"] as OverviewMode[]).map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              data-testid={`period-${m}`}
              onClick={() => setMode(m)}
              className={cn(
                "relative px-3 py-1 text-xs font-medium rounded-full transition-all duration-200 ease-out",
                active
                  ? "bg-background text-foreground shadow-sm ring-1 ring-border/60"
                  : "text-muted-foreground hover:text-foreground hover:bg-background/40"
              )}
            >
              {m === "custom" ? "Custom" : MODE_CONFIG[m].label}
            </button>
          );
        })}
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
    </div>
  );
}

/* ─── Modern shared chart primitives ───────────────────────────────── */

export function ChartCard({
  title, subtitle, action, children, loading, className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  loading?: boolean;
  className?: string;
}) {
  return (
    <div className={cn(
      "group relative bg-card border border-border rounded-xl p-5 shadow-sm",
      "transition-all hover:shadow-md hover:border-border/80",
      className,
    )}>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider truncate">{title}</p>
          {subtitle && (
            <span className="inline-flex items-center rounded-full bg-muted/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-inset ring-border/60 whitespace-nowrap">
              {subtitle}
            </span>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {loading ? <Skeleton className="h-72 w-full rounded-md" /> : children}
    </div>
  );
}

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  fill?: string;
}

export function TooltipCard({
  active, payload, label, formatter, labelFormatter,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
  formatter?: (value: number, name: string) => string;
  labelFormatter?: (label: string | number) => string;
}) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-lg border border-border bg-popover/95 backdrop-blur-sm shadow-lg px-3 py-2 text-xs">
      {label !== undefined && (
        <p className="font-semibold text-foreground mb-1.5">
          {labelFormatter ? labelFormatter(label) : label}
        </p>
      )}
      <div className="space-y-1">
        {payload.map((p, i) => {
          const v = typeof p.value === "number" ? p.value : 0;
          const formatted = formatter ? formatter(v, p.name ?? "") : v.toLocaleString();
          return (
            <div key={i} className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: p.color || p.fill }}
              />
              <span className="text-muted-foreground">{p.name}</span>
              <span className="ml-auto font-semibold text-foreground tabular-nums">{formatted}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Generates a stable gradient `<defs>` id for an area chart, given a base id. */
function gradId(base: string) {
  return `grad-${base}`;
}

/** Modern gradient-area chart suitable for single-series KPI trends. */
export function TrendAreaChart<T extends Record<string, unknown>>({
  data, dataKey, name, color, height = 280, yMaxValues,
  valueFormatter, labelKey = "label",
}: {
  data: T[];
  dataKey: string;
  name: string;
  color: string;
  height?: number;
  yMaxValues?: (number | null | undefined)[];
  valueFormatter?: (v: number) => string;
  labelKey?: string;
}) {
  const id = gradId(`${dataKey}-${color.replace(/[^a-z0-9]/gi, "")}`);
  const yMax = yMaxValues
    ? niceMax(yMaxValues)
    : niceMax(data.map((d) => Number(d[dataKey] ?? 0)));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 12, right: 8, left: -16, bottom: 16 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.32} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214,32%,91%)" vertical={false} />
        <XAxis
          dataKey={labelKey}
          tick={RotatedTick as never}
          interval={0}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 10, fill: "hsl(215,16%,47%)" }}
          domain={[0, yMax]}
          axisLine={false}
          tickLine={false}
          width={56}
          tickFormatter={(v: number) => valueFormatter ? valueFormatter(v) : v.toLocaleString()}
        />
        <Tooltip
          content={(props) => (
            <TooltipCard
              {...(props as Parameters<typeof TooltipCard>[0])}
              formatter={(v) => valueFormatter ? valueFormatter(v) : v.toLocaleString()}
            />
          )}
          cursor={{ stroke: color, strokeOpacity: 0.18, strokeWidth: 28 }}
        />
        <Area
          type="monotone"
          dataKey={dataKey}
          name={name}
          stroke={color}
          strokeWidth={2.5}
          fill={`url(#${id})`}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "white" }}
          dot={{ r: 2.5, fill: color, strokeWidth: 0 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
