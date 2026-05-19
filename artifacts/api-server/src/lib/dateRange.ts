/**
 * Date range utilities for analytics endpoints.
 *
 * Supported query param patterns:
 *   ?period=weekly&date=2025-05-05          → Monday–Sunday of the week containing that date
 *   ?period=monthly&month=2025-05           → Full calendar month
 *   ?period=last4weeks                      → Last 28 days ending today
 *   ?period=last12weeks                     → Last 84 days ending today
 *   ?period=last6months                     → Last 6 calendar months ending today
 *   ?period=last12months                    → Last 12 calendar months ending today
 *   ?period=custom&startDate=…&endDate=…    → Arbitrary date range
 */

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  label: string;     // Human-readable label for the period
}

export function toYMD(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Return the Monday of the ISO week containing the given date. */
function weekStart(d: Date): Date {
  const copy = new Date(d);
  const day = copy.getUTCDay(); // 0 = Sun, 1 = Mon, …
  const diff = day === 0 ? -6 : 1 - day;
  copy.setUTCDate(copy.getUTCDate() + diff);
  return copy;
}

/** Subtract N days from today → YYYY-MM-DD */
function daysAgo(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return toYMD(d);
}

/** Subtract N calendar months from today → YYYY-MM-DD */
function monthsAgo(n: number): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - n);
  return toYMD(d);
}

export function parsePeriod(
  period: string | undefined,
  dateParam: string | undefined,
  monthParam: string | undefined,
  startDateParam?: string,
  endDateParam?: string,
): DateRange {
  const today = toYMD(new Date());

  if (period === "last4weeks") {
    return { startDate: daysAgo(27), endDate: today, label: "Last 4 Weeks" };
  }

  if (period === "last12weeks") {
    return { startDate: daysAgo(83), endDate: today, label: "Last 12 Weeks" };
  }

  if (period === "last6months") {
    return { startDate: monthsAgo(6), endDate: today, label: "Last 6 Months" };
  }

  if (period === "last12months") {
    return { startDate: monthsAgo(12), endDate: today, label: "Last 12 Months" };
  }

  if (period === "custom") {
    const s = startDateParam ?? "";
    const e = endDateParam ?? today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      throw new Error(`Invalid startDate: "${s}". Expected YYYY-MM-DD.`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) {
      throw new Error(`Invalid endDate: "${e}". Expected YYYY-MM-DD.`);
    }
    if (s > e) {
      throw new Error(`startDate "${s}" must not be after endDate "${e}".`);
    }
    return { startDate: s, endDate: e, label: `${s} – ${e}` };
  }

  if (period === "monthly") {
    const raw = monthParam ?? new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(raw)) {
      throw new Error(`Invalid month param: "${raw}". Expected YYYY-MM.`);
    }
    const [year, mon] = raw.split("-").map(Number) as [number, number];
    const start = new Date(Date.UTC(year, mon - 1, 1));
    const end = new Date(Date.UTC(year, mon, 0));
    return {
      startDate: toYMD(start),
      endDate: toYMD(end),
      label: raw,
    };
  }

  // Default: weekly (Mon–Sun)
  const refDate = dateParam ? new Date(dateParam + "T00:00:00Z") : new Date();
  if (isNaN(refDate.getTime())) {
    throw new Error(`Invalid date param: "${dateParam}". Expected YYYY-MM-DD.`);
  }
  const monday = weekStart(refDate);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    startDate: toYMD(monday),
    endDate: toYMD(sunday),
    label: `${toYMD(monday)} – ${toYMD(sunday)}`,
  };
}
