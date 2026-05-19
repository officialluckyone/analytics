import { addWeeks, addMonths, startOfWeek, format } from "date-fns";
import { cn } from "@/lib/utils";

export type OverviewMode = "4w" | "12w" | "6m" | "12m" | "custom";

export const MODE_CONFIG: Record<Exclude<OverviewMode, "custom">, { count: number; periodMode: "weekly" | "monthly"; label: string }> = {
  "4w": { count: 4, periodMode: "weekly", label: "4 Weeks" },
  "12w": { count: 12, periodMode: "weekly", label: "12 Weeks" },
  "6m": { count: 6, periodMode: "monthly", label: "6 Months" },
  "12m": { count: 12, periodMode: "monthly", label: "12 Months" },
};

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
  mode,
  setMode,
  customStart,
  setCustomStart,
  customEnd,
  setCustomEnd,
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
      <div className="flex items-center rounded-md border border-border overflow-hidden bg-background">
        {(["4w", "12w", "6m", "12m", "custom"] as OverviewMode[]).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={cn(
              "px-3 py-1.5 text-xs font-medium transition-colors border-r border-border last:border-0",
              mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
            )}
          >
            {m === "custom" ? "Custom" : MODE_CONFIG[m].label}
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
    </div>
  );
}
