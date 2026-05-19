/**
 * GA4 Data API integration using the `analyticsdata` v1beta client via googleapis.
 *
 * Requires:
 *  - Google OAuth tokens stored for the requesting user (via Task #1 OAuth flow)
 *  - `ga4PropertyId` set in client_credentials (numeric property ID, e.g. "123456789")
 *    NOT the measurement ID (G-XXXXXXX). Find it in GA4 Admin → Property Settings.
 *
 * Metrics returned:
 *  - sessions
 *  - activeUsers
 *  - conversions (key events / goal completions)
 *  - conversionRate (conversions / sessions, expressed as percentage 0–100)
 *  - conversionsByEvent: breakdown of key events by eventName, mapped to human-readable labels
 */

import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import type { DateRange } from "../lib/dateRange";

/** Maps GA4 event names to human-readable conversion type labels. */
const EVENT_LABELS: Record<string, string> = {
  generate_lead: "Lead Generated",
  submit_form: "Form Submission",
  contact: "Contact",
  purchase: "Purchase",
  begin_checkout: "Checkout Started",
  add_to_cart: "Add to Cart",
  sign_up: "Sign Up",
  login: "Login",
  file_download: "File Download",
  video_complete: "Video Completed",
  scroll: "Scroll Engagement",
  click: "Outbound Click",
  page_view: "Page View",
  session_start: "Session Start",
  first_visit: "First Visit",
};

function labelForEvent(eventName: string): string {
  return EVENT_LABELS[eventName] ?? eventName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface ConversionByEvent {
  eventName: string;
  label: string;
  count: number;
}

export interface GA4Data {
  sessions: number;
  activeUsers: number;
  conversions: number;
  conversionRate: number; // 0–100 (percent)
  conversionsByEvent: ConversionByEvent[];
  period: DateRange;
}

export async function fetchGA4Data(
  auth: OAuth2Client,
  ga4PropertyId: string,
  period: DateRange,
): Promise<GA4Data> {
  const analyticsdata = google.analyticsdata({
    version: "v1beta",
    auth,
  });

  // Two parallel requests: totals report + per-event breakdown
  const [totalsResponse, eventsResponse] = await Promise.all([
    analyticsdata.properties.runReport({
      property: `properties/${ga4PropertyId}`,
      requestBody: {
        dateRanges: [{ startDate: period.startDate, endDate: period.endDate }],
        metrics: [
          { name: "sessions" },
          { name: "activeUsers" },
          { name: "keyEvents" },
        ],
        metricAggregations: ["TOTAL"],
      },
    }),
    analyticsdata.properties.runReport({
      property: `properties/${ga4PropertyId}`,
      requestBody: {
        dateRanges: [{ startDate: period.startDate, endDate: period.endDate }],
        dimensions: [{ name: "eventName" }],
        metrics: [{ name: "keyEvents" }],
        // Only include rows where keyEvents > 0
        dimensionFilter: {
          filter: {
            fieldName: "isKeyEvent",
            stringFilter: { value: "true" },
          },
        },
      },
    }),
  ]);

  // ── Totals ──
  const totals = totalsResponse.data.totals?.[0]?.metricValues;
  const rows = totalsResponse.data.rows ?? [];

  let sessions = 0;
  let activeUsers = 0;
  let conversions = 0;
  let conversionRate = 0;

  if (totals && totals.length >= 3) {
    sessions = parseFloat(totals[0]?.value ?? "0") || 0;
    activeUsers = parseFloat(totals[1]?.value ?? "0") || 0;
    conversions = parseFloat(totals[2]?.value ?? "0") || 0;
    conversionRate = sessions > 0 ? (conversions / sessions) * 100 : 0;
  } else if (rows.length > 0) {
    for (const row of rows) {
      const vals = row.metricValues ?? [];
      sessions += parseFloat(vals[0]?.value ?? "0") || 0;
      activeUsers += parseFloat(vals[1]?.value ?? "0") || 0;
      conversions += parseFloat(vals[2]?.value ?? "0") || 0;
    }
    conversionRate = sessions > 0 ? (conversions / sessions) * 100 : 0;
  }

  // ── Per-event breakdown ──
  const conversionsByEvent: ConversionByEvent[] = [];
  for (const row of eventsResponse.data.rows ?? []) {
    const eventName = row.dimensionValues?.[0]?.value ?? "";
    const count = parseFloat(row.metricValues?.[0]?.value ?? "0") || 0;
    if (eventName && count > 0) {
      conversionsByEvent.push({ eventName, label: labelForEvent(eventName), count: Math.round(count) });
    }
  }
  // Sort descending by count
  conversionsByEvent.sort((a, b) => b.count - a.count);

  return {
    sessions: Math.round(sessions),
    activeUsers: Math.round(activeUsers),
    conversions: Math.round(conversions),
    conversionRate: parseFloat(conversionRate.toFixed(2)),
    conversionsByEvent,
    period,
  };
}
