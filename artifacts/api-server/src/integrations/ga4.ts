/**
 * GA4 Data API integration using the `analyticsdata` v1beta client via googleapis.
 *
 * Requires:
 *  - Google OAuth tokens / GOOGLE_REFRESH_TOKEN secret
 *  - `ga4PropertyId` set in client_credentials (numeric property ID, e.g. "123456789")
 *    NOT the measurement ID (G-XXXXXXX). Find it in GA4 Admin → Property Settings.
 *
 * Per-client settings (see GA4Settings) optionally filter results:
 *  - allowedCountries (ISO alpha-2 codes) - restrict to those country IDs.
 *  - selfReferralDomains - re-classify sessions whose `sessionSource` matches as Direct.
 *  - conversionEventMap - override phone vs webform classification per event name.
 */

import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import type { DateRange } from "../lib/dateRange";

const PHONE_CALL_EVENT = "phone_call_click";

/**
 * Default category for an unmapped event.
 * Any GA4 event whose name contains "phone_call" / "phone call"
 * (case-insensitive) is treated as a phone call by default - matches what the
 * client-settings UI shows as the inferred default so the two cannot drift.
 * Everything else defaults to webform.
 */
function defaultCategoryFor(eventName: string): "phone" | "webform" {
  const n = eventName.toLowerCase();
  if (n.includes("phone_call") || n.includes("phone call")) return "phone";
  return "webform";
}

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

export type ConversionCategory = "webform" | "phone" | "ignore";

export interface GA4Settings {
  allowedCountries?: string[] | null;
  selfReferralDomains?: string[] | null;
  conversionEventMap?: Record<string, ConversionCategory> | null;
}

/**
 * Compile self-referral patterns (supports leading "*." wildcard) into a matcher.
 * Inputs are normalized to a hostname before matching - accepts either a bare
 * domain (e.g. "staging.example.com") or a full URL (e.g.
 * "https://staging.example.com/foo").
 */
function buildReferralMatcher(domains: string[] | null | undefined): (input: string) => boolean {
  const cleaned = (domains ?? [])
    .map((d) => d.trim().toLowerCase())
    .filter((d) => d.length > 0);
  if (cleaned.length === 0) return () => false;

  const exact = new Set<string>();
  const suffixes: string[] = [];
  for (const d of cleaned) {
    if (d.startsWith("*.")) suffixes.push(d.slice(1)); // ".example.com"
    else exact.add(d);
  }

  function extractHost(raw: string): string {
    const s = raw.trim().toLowerCase();
    if (!s) return "";
    if (s.includes("://")) {
      try {
        return new URL(s).hostname;
      } catch {
        return s;
      }
    }
    // Strip any leading path / port / leading "www." for tolerance.
    const noPath = s.split("/")[0] ?? s;
    return noPath.split(":")[0] ?? noPath;
  }

  return (input: string) => {
    const host = extractHost(input);
    if (!host) return false;
    if (exact.has(host)) return true;
    for (const suf of suffixes) {
      if (host.endsWith(suf)) return true;
    }
    return false;
  };
}

function categorize(
  eventName: string,
  map: Record<string, ConversionCategory> | null | undefined,
): ConversionCategory {
  const mapped = map?.[eventName];
  if (mapped) return mapped;
  return defaultCategoryFor(eventName);
}

function countryFilter(allowed: string[] | null | undefined) {
  const list = (allowed ?? []).map((c) => c.trim()).filter((c) => c.length > 0);
  if (list.length === 0) return null;
  return {
    filter: {
      fieldName: "countryId",
      inListFilter: { values: list, caseSensitive: false },
    },
  };
}

export interface ConversionByEvent {
  eventName: string;
  label: string;
  count: number;
  isPhoneCall: boolean;
  category: ConversionCategory;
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
  conversions: number;       // total key events (excluding "ignore"-mapped events)
  phoneCalls: number;        // sum of events mapped to "phone"
  webformConversions: number; // sum of events mapped to "webform"
  conversionRate: number;    // 0-100 (percent), based on total conversions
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
  settings: GA4Settings = {},
): Promise<GA4Data> {
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });
  const property = `properties/${ga4PropertyId}`;
  const dateRanges = [{ startDate: period.startDate, endDate: period.endDate }];

  const matchesSelfReferral = buildReferralMatcher(settings.selfReferralDomains);
  const countryDimFilter = countryFilter(settings.allowedCountries);
  const keyEventFilter = { fieldName: "isKeyEvent", stringFilter: { value: "true" } };

  // Combine country filter with other filters when present
  const compose = (extra?: object) => {
    const filters: object[] = [];
    if (countryDimFilter) filters.push(countryDimFilter);
    if (extra) filters.push(extra);
    if (filters.length === 0) return undefined;
    if (filters.length === 1) return filters[0];
    return { andGroup: { expressions: filters } };
  };

  const [totalsResponse, eventsResponse, dailyChannelResponse] = await Promise.all([
    // 1. Aggregate totals
    analyticsdata.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "keyEvents" }],
        metricAggregations: ["TOTAL"],
        ...(countryDimFilter ? { dimensionFilter: countryDimFilter } : {}),
      },
    }),
    // 2. Per-event breakdown (key events only)
    analyticsdata.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: "eventName" }],
        metrics: [{ name: "keyEvents" }],
        dimensionFilter: compose({ filter: keyEventFilter }),
      },
    }),
    // 3. Daily breakdown by channel group + sessionSource (used to reassign
    //    self-referral sessions into Direct). Only session-scoped dimensions
    //    are included here - mixing event-scoped dimensions like pageReferrer
    //    with the session-scoped `sessions` metric causes GA4 to fragment a
    //    single session across every event-row combination, which inflates
    //    the totals and makes "Traffic by Lead Source" disagree with the
    //    "Traffic" KPI. `sessionSource` already captures the originating
    //    referrer for self-referral detection.
    analyticsdata.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [
          { name: "date" },
          { name: "sessionDefaultChannelGroup" },
          { name: "sessionSource" },
        ],
        metrics: [{ name: "sessions" }, { name: "keyEvents" }],
        orderBys: [{ dimension: { dimensionName: "date" } }],
        ...(countryDimFilter ? { dimensionFilter: countryDimFilter } : {}),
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

  // ── Per-event breakdown + phone/webform split (using per-client mapping) ──
  const conversionsByEvent: ConversionByEvent[] = [];
  let phoneCalls = 0;
  let webformConversions = 0;
  let ignoredConversions = 0;

  for (const row of eventsResponse.data.rows ?? []) {
    const eventName = row.dimensionValues?.[0]?.value ?? "";
    const count = parseFloat(row.metricValues?.[0]?.value ?? "0") || 0;
    if (eventName && count > 0) {
      const category = categorize(eventName, settings.conversionEventMap);
      const rounded = Math.round(count);
      if (category === "phone") phoneCalls += rounded;
      else if (category === "webform") webformConversions += rounded;
      else ignoredConversions += rounded;
      conversionsByEvent.push({
        eventName,
        label: labelForEvent(eventName),
        count: rounded,
        isPhoneCall: category === "phone",
        category,
      });
    }
  }
  conversionsByEvent.sort((a, b) => b.count - a.count);

  // Conversions excludes "ignore"-mapped events
  conversions = Math.max(0, Math.round(conversions) - ignoredConversions);
  const conversionRate = sessions > 0 ? (conversions / sessions) * 100 : 0;

  // ── Daily by channel (with self-referral reassignment) ──
  const dailyAgg = new Map<string, { sessions: number; conversions: number }>();
  for (const row of dailyChannelResponse.data.rows ?? []) {
    const rawDate = row.dimensionValues?.[0]?.value ?? "";
    let channel = row.dimensionValues?.[1]?.value ?? "Unassigned";
    const source = row.dimensionValues?.[2]?.value ?? "";
    const rowSessions = parseFloat(row.metricValues?.[0]?.value ?? "0") || 0;
    const rowConversions = parseFloat(row.metricValues?.[1]?.value ?? "0") || 0;
    if (rowSessions === 0 && rowConversions === 0) continue;

    if (matchesSelfReferral(source)) channel = "Direct";

    const date = rawDate.length === 8
      ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
      : rawDate;
    const key = `${date}|${channel}`;
    const existing = dailyAgg.get(key);
    if (existing) {
      existing.sessions += rowSessions;
      existing.conversions += rowConversions;
    } else {
      dailyAgg.set(key, { sessions: rowSessions, conversions: rowConversions });
    }
  }

  const dailyByChannel: DailyChannelRow[] = Array.from(dailyAgg.entries())
    .map(([k, v]) => {
      const [date, channel] = k.split("|");
      return { date, channel, sessions: Math.round(v.sessions), conversions: Math.round(v.conversions) };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.channel.localeCompare(b.channel));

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
    webformConversions,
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
  settings: GA4Settings = {},
): Promise<GA4TrafficRow[]> {
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });
  const property = `properties/${ga4PropertyId}`;
  const countryDimFilter = countryFilter(settings.allowedCountries);
  const matchesSelfReferral = buildReferralMatcher(settings.selfReferralDomains);

  const response = await analyticsdata.properties.runReport({
    property,
    requestBody: {
      dateRanges: [{ startDate: period.startDate, endDate: period.endDate }],
      // Session-scoped dimensions only - see comment in fetchGA4Data on
      // report #3 for why mixing event-scoped pageReferrer with the
      // `sessions` metric inflates totals.
      dimensions: [
        { name: "date" },
        { name: "sessionDefaultChannelGroup" },
        { name: "sessionSourceMedium" },
        { name: "sessionSource" },
      ],
      metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "keyEvents" }],
      orderBys: [
        { dimension: { dimensionName: "date" }, desc: true },
        { metric: { metricName: "sessions" }, desc: true },
      ],
      ...(countryDimFilter ? { dimensionFilter: countryDimFilter } : {}),
    },
  });

  return (response.data.rows ?? []).map((row) => {
    const rawDate = row.dimensionValues?.[0]?.value ?? "";
    const date = rawDate.length === 8
      ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
      : rawDate;
    const sessionSource = row.dimensionValues?.[3]?.value ?? "";
    const channelGroup =
      matchesSelfReferral(sessionSource)
        ? "Direct"
        : (row.dimensionValues?.[1]?.value ?? "");
    return {
      date,
      channelGroup,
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
  settings: GA4Settings = {},
): Promise<GA4EventRow[]> {
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });
  const property = `properties/${ga4PropertyId}`;
  const countryDimFilter = countryFilter(settings.allowedCountries);
  const keyEventFilter = { fieldName: "isKeyEvent", stringFilter: { value: "true" } };
  const dimensionFilter = countryDimFilter
    ? { andGroup: { expressions: [countryDimFilter, { filter: keyEventFilter }] } }
    : { filter: keyEventFilter };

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
      dimensionFilter,
      orderBys: [
        { dimension: { dimensionName: "date" }, desc: true },
        { metric: { metricName: "keyEvents" }, desc: true },
      ],
    },
  });

  const ignoreSet = new Set(
    Object.entries(settings.conversionEventMap ?? {})
      .filter(([, v]) => v === "ignore")
      .map(([k]) => k),
  );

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
    .filter((r) => r.keyEvents > 0 && !ignoreSet.has(r.eventName));
}

/**
 * Fetch the list of distinct GA4 conversion (key) event names reported in the last
 * `lookbackDays`. Used by the per-client conversion event mapping UI.
 */
export async function fetchGA4ConversionEventNames(
  auth: OAuth2Client,
  ga4PropertyId: string,
  lookbackDays = 90,
): Promise<string[]> {
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });
  const property = `properties/${ga4PropertyId}`;
  const response = await analyticsdata.properties.runReport({
    property,
    requestBody: {
      dateRanges: [{ startDate: `${lookbackDays}daysAgo`, endDate: "today" }],
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "keyEvents" }],
      dimensionFilter: {
        filter: { fieldName: "isKeyEvent", stringFilter: { value: "true" } },
      },
      orderBys: [{ metric: { metricName: "keyEvents" }, desc: true }],
      limit: "200",
    },
  });

  const names = new Set<string>();
  for (const row of response.data.rows ?? []) {
    const name = row.dimensionValues?.[0]?.value;
    const keyEvents = parseFloat(row.metricValues?.[0]?.value ?? "0") || 0;
    if (name && keyEvents > 0) names.add(name);
  }
  return Array.from(names).sort();
}
