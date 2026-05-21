import { addWeeks, addMonths, startOfWeek, startOfMonth, format } from "date-fns";
import type { ReactNode, JSX } from "react";
import {
  BarChart, Bar, LabelList, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from "recharts";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

export type OverviewMode = "thisMonth" | "lastMonth" | "4w" | "12w" | "6m" | "12m" | "custom";

export const MODE_CONFIG: Record<Exclude<OverviewMode, "custom">, { count: number; periodMode: "weekly" | "monthly"; label: string }> = {
  thisMonth: { count: 1, periodMode: "monthly", label: "This Month" },
  lastMonth: { count: 1, periodMode: "monthly", label: "Last Month" },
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
  const now = new Date();
  if (mode === "thisMonth") {
    const m = startOfMonth(now);
    return [{ params: { period: "monthly" as const, month: format(m, "yyyy-MM") }, label: format(m, "MMM yy") }];
  }
  if (mode === "lastMonth") {
    const m = startOfMonth(addMonths(now, -1));
    return [{ params: { period: "monthly" as const, month: format(m, "yyyy-MM") }, label: format(m, "MMM yy") }];
  }
  const { count, periodMode } = MODE_CONFIG[mode];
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

/** Shared bar-radius for consistency across every chart. */
export const BAR_RADIUS: [number, number, number, number] = [6, 6, 0, 0];

/** Props Recharts passes to a custom `<Bar shape>` render function. */
interface BarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  dataKey?: string;
  payload?: Record<string, unknown>;
}

/**
 * Custom bar shape for stacked charts.  Applies rounded top corners only to
 * whichever segment is the topmost non-zero value in the stack (identified by
 * `payload.__topChannel === dataKey`). All other segments render as plain
 * rectangles so the visual radius always appears at the actual top of the bar.
 *
 * The parameter is `unknown` because `ActiveShape<BarProps, SVGPathElement>`
 * includes `(props: unknown) => JSX.Element` as a union member - the only
 * member that lets `shape={RoundedTopBar}` compile cast-free at call sites.
 * The single internal cast targets the named `BarShapeProps` interface above.
 */
export function RoundedTopBar(props: unknown): JSX.Element {
  const p = props as BarShapeProps;
  const x = p.x ?? 0;
  const y = p.y ?? 0;
  const width = p.width ?? 0;
  const height = p.height ?? 0;

  if (width <= 0 || height <= 0) return <g />;

  const isTop = p.dataKey !== undefined && p.payload?.__topChannel === p.dataKey;
  const r = isTop ? Math.min(6, width / 2, height) : 0;
  const d = r > 0
    ? `M${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} H${x} V${y + r} Q${x},${y} ${x + r},${y} Z`
    : `M${x},${y} H${x + width} V${y + height} H${x} Z`;
  return <path d={d} fill={p.fill} />;
}

/**
 * Reusable label helper for vertical bar charts. Call as a **function** (not
 * JSX) inside a `<Bar>` so Recharts' `findAllByType` sees a `LabelList`
 * element rather than a `BarLabel` element:
 *
 *   `<Bar>{BarLabel({ dataKey: "sessions", formatter: fmtNum })}</Bar>`
 *
 * Zero values are suppressed so empty bars stay uncluttered.
 */
export function BarLabel({
  dataKey,
  formatter,
}: {
  dataKey: string;
  formatter?: (v: number) => string;
}) {
  return (
    <LabelList
      dataKey={dataKey}
      position="top"
      style={{ fontSize: 10, fill: "hsl(215,16%,47%)" }}
      formatter={(v: number) => v === 0 ? "" : (formatter ? formatter(v) : v.toLocaleString())}
    />
  );
}

/** Legend style: small font + ≥10px gap below the date labels. */
export const LEGEND_STYLE = { fontSize: 10, paddingTop: 12, lineHeight: "14px" } as const;

export function PeriodSelector({
  mode, setMode, customStart, setCustomStart, customEnd, setCustomEnd, modes,
}: {
  mode: OverviewMode;
  setMode: (m: OverviewMode) => void;
  customStart: string;
  setCustomStart: (s: string) => void;
  customEnd: string;
  setCustomEnd: (s: string) => void;
  /** Override which presets are shown. Defaults to the full set. */
  modes?: OverviewMode[];
}) {
  const visible = modes ?? (["thisMonth", "lastMonth", "4w", "12w", "6m", "12m", "custom"] as OverviewMode[]);
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <div className="inline-flex items-center gap-0.5 rounded-full border border-border bg-muted/50 p-1 shadow-sm">
        {visible.map((m) => {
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
          <span className="text-muted-foreground">-</span>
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
  title, subtitle, action, children, loading, error, className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  loading?: boolean;
  error?: boolean;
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
      {loading
        ? <Skeleton className="h-72 w-full rounded-md" />
        : error
          ? (
            <div className="h-72 w-full rounded-md border border-dashed border-border/70 bg-muted/20 flex flex-col items-center justify-center gap-1.5 text-center px-6">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-amber-500"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
              <p className="text-sm font-medium text-foreground">Data unavailable</p>
              <p className="text-xs text-muted-foreground max-w-xs">We couldn't load this data source. Check the client's integration settings or try refreshing.</p>
            </div>
          )
          : children}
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

/** Modern single-series bar chart suitable for KPI trends. */
export function TrendBarChart<T extends Record<string, unknown>>({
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
  const yMax = yMaxValues
    ? niceMax(yMaxValues)
    : niceMax(data.map((d) => Number(d[dataKey] ?? 0)));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 12, right: 8, left: -16, bottom: 16 }}>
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
          cursor={{ fill: "hsl(214,32%,91%)", fillOpacity: 0.3 }}
        />
        <Bar dataKey={dataKey} name={name} fill={color} radius={BAR_RADIUS}>
          {BarLabel({ dataKey, formatter: valueFormatter })}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/**
 * Backwards-compatible alias. The user reverted to bar charts in round 2;
 * keeping `TrendAreaChart` as an alias avoids breaking any remaining imports
 * while delivering the new bar visual everywhere.
 */
export const TrendAreaChart = TrendBarChart;
