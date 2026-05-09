/**
 * Date range utilities for analytics endpoints.
 *
 * Supported query param patterns:
 *   ?period=weekly&date=2025-05-05   → Monday–Sunday of the week containing that date
 *   ?period=monthly&month=2025-05    → Full calendar month
 */

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  label: string;     // Human-readable label for the period
}

function toYMD(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Return the Monday of the ISO week containing the given date. */
function weekStart(d: Date): Date {
  const copy = new Date(d);
  const day = copy.getUTCDay(); // 0 = Sun, 1 = Mon, …
  const diff = day === 0 ? -6 : 1 - day; // Mon = 0 offset
  copy.setUTCDate(copy.getUTCDate() + diff);
  return copy;
}

export function parsePeriod(
  period: string | undefined,
  dateParam: string | undefined,
  monthParam: string | undefined,
): DateRange {
  if (period === "monthly") {
    const raw = monthParam ?? new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(raw)) {
      throw new Error(`Invalid month param: "${raw}". Expected YYYY-MM.`);
    }
    const [year, mon] = raw.split("-").map(Number) as [number, number];
    const start = new Date(Date.UTC(year, mon - 1, 1));
    const end = new Date(Date.UTC(year, mon, 0)); // last day of month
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
