/**
 * GA4 Data API integration using the `analyticsdata` v1beta client via googleapis.
 *
 * Requires:
 *  - Google OAuth tokens / GOOGLE_REFRESH_TOKEN secret
 *  - `ga4PropertyId` set in client_credentials (numeric property ID, e.g. "123456789")
 *    NOT the measurement ID (G-XXXXXXX). Find it in GA4 Admin → Property Settings.
 *
 * phone_call_click events are separated from webform conversions in all totals.
 */

import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import type { DateRange } from "../lib/dateRange";

const PHONE_CALL_EVENT = "phone_call_click";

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
  phone_call_click: "Phone Call",
  webform_lead: "Web Form Lead",
};

function labelForEvent(eventName: string): string {
  return EVENT_LABELS[eventName] ?? eventName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface ConversionByEvent {
  eventName: string;
  label: string;
  count: number;
  isPhoneCall: boolean;
}

export interface DailyChannelRow {
  date: string;        // YYYY-MM-DD
  channel: string;     // GA4 sessionDefaultChannelGroup value
  sessions: number;
  conversions: number;
}

/** One row per date, summed across all channels. */
export interface GA4DailyRow {
  date: string;        // YYYY-MM-DD
  sessions: number;
  conversions: number;
}

export interface GA4Data {
  sessions: number;
  activeUsers: number;
  conversions: number;       // total key events
  phoneCalls: number;        // key events where eventName = phone_call_click
  webformConversions: number; // conversions minus phone calls
  conversionRate: number;    // 0–100 (percent), based on total conversions
  conversionsByEvent: ConversionByEvent[];
  dailyByChannel: DailyChannelRow[]; // one row per date×channel
  dailySeries: GA4DailyRow[];        // one row per date (aggregated across channels)
  period: DateRange;
}

// ── Raw data types ────────────────────────────────────────────────────────────

export interface GA4TrafficRow {
  date: string;
  channelGroup: string;
  sourceMedium: string;
  sessions: number;
  totalUsers: number;
  keyEvents: number;
}

export interface GA4EventRow {
  date: string;
  eventName: string;
  channelGroup: string;
  totalUsers: number;
  keyEvents: number;
}

// ── Main fetch ────────────────────────────────────────────────────────────────

export async function fetchGA4Data(
  auth: OAuth2Client,
  ga4PropertyId: string,
  period: DateRange,
): Promise<GA4Data> {
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });
  const property = `properties/${ga4PropertyId}`;
  const dateRanges = [{ startDate: period.startDate, endDate: period.endDate }];

  const [totalsResponse, eventsResponse, dailyChannelResponse] = await Promise.all([
    // 1. Aggregate totals
    analyticsdata.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "keyEvents" }],
        metricAggregations: ["TOTAL"],
      },
    }),
    // 2. Per-event breakdown (key events only)
    analyticsdata.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: "eventName" }],
        metrics: [{ name: "keyEvents" }],
        dimensionFilter: {
          filter: { fieldName: "isKeyEvent", stringFilter: { value: "true" } },
        },
      },
    }),
    // 3. Daily breakdown by channel group
    analyticsdata.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: "date" }, { name: "sessionDefaultChannelGroup" }],
        metrics: [{ name: "sessions" }, { name: "keyEvents" }],
        orderBys: [{ dimension: { dimensionName: "date" } }],
      },
    }),
  ]);

  // ── Totals ──
  const totals = totalsResponse.data.totals?.[0]?.metricValues;
  const rows = totalsResponse.data.rows ?? [];

  let sessions = 0;
  let activeUsers = 0;
  let conversions = 0;

  if (totals && totals.length >= 3) {
    sessions = parseFloat(totals[0]?.value ?? "0") || 0;
    activeUsers = parseFloat(totals[1]?.value ?? "0") || 0;
    conversions = parseFloat(totals[2]?.value ?? "0") || 0;
  } else if (rows.length > 0) {
    for (const row of rows) {
      const vals = row.metricValues ?? [];
      sessions += parseFloat(vals[0]?.value ?? "0") || 0;
      activeUsers += parseFloat(vals[1]?.value ?? "0") || 0;
      conversions += parseFloat(vals[2]?.value ?? "0") || 0;
    }
  }

  const conversionRate = sessions > 0 ? (conversions / sessions) * 100 : 0;

  // ── Per-event breakdown + phone/webform split ──
  const conversionsByEvent: ConversionByEvent[] = [];
  let phoneCalls = 0;

  for (const row of eventsResponse.data.rows ?? []) {
    const eventName = row.dimensionValues?.[0]?.value ?? "";
    const count = parseFloat(row.metricValues?.[0]?.value ?? "0") || 0;
    if (eventName && count > 0) {
      const isPhoneCall = eventName === PHONE_CALL_EVENT;
      if (isPhoneCall) phoneCalls += Math.round(count);
      conversionsByEvent.push({
        eventName,
        label: labelForEvent(eventName),
        count: Math.round(count),
        isPhoneCall,
      });
    }
  }
  conversionsByEvent.sort((a, b) => b.count - a.count);

  // ── Daily by channel ──
  const dailyByChannel: DailyChannelRow[] = [];
  for (const row of dailyChannelResponse.data.rows ?? []) {
    const rawDate = row.dimensionValues?.[0]?.value ?? "";
    const channel = row.dimensionValues?.[1]?.value ?? "Unassigned";
    const rowSessions = parseFloat(row.metricValues?.[0]?.value ?? "0") || 0;
    const rowConversions = parseFloat(row.metricValues?.[1]?.value ?? "0") || 0;
    // GA4 date format is YYYYMMDD — convert to YYYY-MM-DD
    const date = rawDate.length === 8
      ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
      : rawDate;
    if (rowSessions > 0 || rowConversions > 0) {
      dailyByChannel.push({ date, channel, sessions: Math.round(rowSessions), conversions: Math.round(rowConversions) });
    }
  }

  // Aggregate dailyByChannel across channels → one row per date
  const dailyMap = new Map<string, { sessions: number; conversions: number }>();
  for (const r of dailyByChannel) {
    const existing = dailyMap.get(r.date);
    if (existing) {
      existing.sessions += r.sessions;
      existing.conversions += r.conversions;
    } else {
      dailyMap.set(r.date, { sessions: r.sessions, conversions: r.conversions });
    }
  }
  const dailySeries: GA4DailyRow[] = Array.from(dailyMap.entries())
    .map(([date, v]) => ({ date, sessions: v.sessions, conversions: v.conversions }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    sessions: Math.round(sessions),
    activeUsers: Math.round(activeUsers),
    conversions: Math.round(conversions),
    phoneCalls,
    webformConversions: Math.max(0, Math.round(conversions) - phoneCalls),
    conversionRate: parseFloat(conversionRate.toFixed(2)),
    conversionsByEvent,
    dailyByChannel,
    dailySeries,
    period,
  };
}

// ── Raw data fetchers ─────────────────────────────────────────────────────────

export async function fetchGA4TrafficRaw(
  auth: OAuth2Client,
  ga4PropertyId: string,
  period: DateRange,
): Promise<GA4TrafficRow[]> {
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });
  const property = `properties/${ga4PropertyId}`;

  const response = await analyticsdata.properties.runReport({
    property,
    requestBody: {
      dateRanges: [{ startDate: period.startDate, endDate: period.endDate }],
      dimensions: [
        { name: "date" },
        { name: "sessionDefaultChannelGroup" },
        { name: "sessionSourceMedium" },
      ],
      metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "keyEvents" }],
      orderBys: [
        { dimension: { dimensionName: "date" }, desc: true },
        { metric: { metricName: "sessions" }, desc: true },
      ],
    },
  });

  return (response.data.rows ?? []).map((row) => {
    const rawDate = row.dimensionValues?.[0]?.value ?? "";
    const date = rawDate.length === 8
      ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
      : rawDate;
    return {
      date,
      channelGroup: row.dimensionValues?.[1]?.value ?? "",
      sourceMedium: row.dimensionValues?.[2]?.value ?? "",
      sessions: parseInt(row.metricValues?.[0]?.value ?? "0", 10) || 0,
      totalUsers: parseInt(row.metricValues?.[1]?.value ?? "0", 10) || 0,
      keyEvents: parseInt(row.metricValues?.[2]?.value ?? "0", 10) || 0,
    };
  });
}

export async function fetchGA4EventsRaw(
  auth: OAuth2Client,
  ga4PropertyId: string,
  period: DateRange,
): Promise<GA4EventRow[]> {
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });
  const property = `properties/${ga4PropertyId}`;

  const response = await analyticsdata.properties.runReport({
    property,
    requestBody: {
      dateRanges: [{ startDate: period.startDate, endDate: period.endDate }],
      dimensions: [
        { name: "date" },
        { name: "eventName" },
        { name: "sessionDefaultChannelGroup" },
      ],
      metrics: [{ name: "totalUsers" }, { name: "keyEvents" }],
      dimensionFilter: {
        filter: { fieldName: "isKeyEvent", stringFilter: { value: "true" } },
      },
      orderBys: [
        { dimension: { dimensionName: "date" }, desc: true },
        { metric: { metricName: "keyEvents" }, desc: true },
      ],
    },
  });

  return (response.data.rows ?? [])
    .map((row) => {
      const rawDate = row.dimensionValues?.[0]?.value ?? "";
      const date = rawDate.length === 8
        ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
        : rawDate;
      return {
        date,
        eventName: row.dimensionValues?.[1]?.value ?? "",
        channelGroup: row.dimensionValues?.[2]?.value ?? "",
        totalUsers: parseInt(row.metricValues?.[0]?.value ?? "0", 10) || 0,
        keyEvents: parseInt(row.metricValues?.[1]?.value ?? "0", 10) || 0,
      };
    })
    .filter((r) => r.keyEvents > 0);
}
