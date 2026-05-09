import { startOfWeek, endOfWeek, startOfMonth, endOfMonth, addWeeks, addMonths, format, parseISO } from "date-fns";

export type PeriodMode = "weekly" | "monthly";

export interface PeriodState {
  mode: PeriodMode;
  anchor: string;
}

export interface PeriodParams {
  period: PeriodMode;
  date?: string;
  month?: string;
}

export function getDefaultPeriod(): PeriodState {
  return {
    mode: "weekly",
    anchor: format(new Date(), "yyyy-MM-dd"),
  };
}

export function getPeriodParams(state: PeriodState): PeriodParams {
  if (state.mode === "weekly") {
    return { period: "weekly", date: state.anchor };
  }
  const d = parseISO(state.anchor);
  return { period: "monthly", month: format(d, "yyyy-MM") };
}

export function getPeriodLabel(state: PeriodState): string {
  const d = parseISO(state.anchor);
  if (state.mode === "weekly") {
    const mon = startOfWeek(d, { weekStartsOn: 1 });
    const sun = endOfWeek(d, { weekStartsOn: 1 });
    if (mon.getMonth() === sun.getMonth()) {
      return `${format(mon, "d")}–${format(sun, "d MMM yyyy")}`;
    }
    return `${format(mon, "d MMM")} – ${format(sun, "d MMM yyyy")}`;
  }
  return format(d, "MMMM yyyy");
}

export function navigatePeriod(state: PeriodState, dir: -1 | 1): PeriodState {
  const d = parseISO(state.anchor);
  if (state.mode === "weekly") {
    return { ...state, anchor: format(addWeeks(d, dir), "yyyy-MM-dd") };
  }
  return { ...state, anchor: format(addMonths(d, dir), "yyyy-MM-dd") };
}

export function isCurrentPeriod(state: PeriodState): boolean {
  const now = new Date();
  const d = parseISO(state.anchor);
  if (state.mode === "weekly") {
    const mon = startOfWeek(now, { weekStartsOn: 1 });
    const anchorMon = startOfWeek(d, { weekStartsOn: 1 });
    return format(mon, "yyyy-MM-dd") === format(anchorMon, "yyyy-MM-dd");
  }
  return format(now, "yyyy-MM") === format(d, "yyyy-MM");
}
