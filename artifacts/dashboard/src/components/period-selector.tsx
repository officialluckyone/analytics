import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  PeriodState,
  getPeriodLabel,
  navigatePeriod,
  isCurrentPeriod,
  getDefaultPeriod,
} from "@/lib/period";

interface PeriodSelectorProps {
  state: PeriodState;
  onChange: (state: PeriodState) => void;
  isRefreshing?: boolean;
  onRefresh?: () => void;
}

export function PeriodSelector({ state, onChange, isRefreshing, onRefresh }: PeriodSelectorProps) {
  const label = getPeriodLabel(state);
  const isCurrent = isCurrentPeriod(state);

  function setMode(mode: "weekly" | "monthly") {
    if (mode !== state.mode) {
      onChange({ ...getDefaultPeriod(), mode });
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center rounded-md border border-border overflow-hidden">
        <button
          onClick={() => setMode("weekly")}
          data-testid="period-mode-weekly"
          className={cn(
            "px-3 py-1.5 text-xs font-medium transition-colors",
            state.mode === "weekly"
              ? "bg-primary text-primary-foreground"
              : "bg-background text-muted-foreground hover:bg-muted"
          )}
        >
          Weekly
        </button>
        <button
          onClick={() => setMode("monthly")}
          data-testid="period-mode-monthly"
          className={cn(
            "px-3 py-1.5 text-xs font-medium transition-colors border-l border-border",
            state.mode === "monthly"
              ? "bg-primary text-primary-foreground"
              : "bg-background text-muted-foreground hover:bg-muted"
          )}
        >
          Monthly
        </button>
      </div>

      <div className="flex items-center gap-1 rounded-md border border-border bg-background">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onChange(navigatePeriod(state, -1))}
          data-testid="period-prev"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <span
          className="text-sm font-medium px-2 min-w-[160px] text-center whitespace-nowrap"
          data-testid="period-label"
        >
          {label}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onChange(navigatePeriod(state, 1))}
          disabled={isCurrent}
          data-testid="period-next"
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      {!isCurrent && (
        <Button
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          onClick={() => onChange(getDefaultPeriod())}
          data-testid="period-current"
        >
          Current
        </Button>
      )}

      {onRefresh && (
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={onRefresh}
          disabled={isRefreshing}
          data-testid="button-refresh"
          title="Refresh data"
        >
          <RefreshCw className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")} />
        </Button>
      )}
    </div>
  );
}
