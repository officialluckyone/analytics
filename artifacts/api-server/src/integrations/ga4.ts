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
 *  - conversionRate (conversions / sessions)
 */

import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import type { DateRange } from "../lib/dateRange";

export interface GA4Data {
  sessions: number;
  activeUsers: number;
  conversions: number;
  conversionRate: number; // 0–100 (percent)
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

  const response = await analyticsdata.properties.runReport({
    property: `properties/${ga4PropertyId}`,
    requestBody: {
      dateRanges: [
        {
          startDate: period.startDate,
          endDate: period.endDate,
        },
      ],
      metrics: [
        { name: "sessions" },
        { name: "activeUsers" },
        { name: "keyEvents" },
        { name: "keyEventRate" },
      ],
    },
  });

  const rows = response.data.rows ?? [];
  const totals = response.data.totals?.[0]?.metricValues;

  let sessions = 0;
  let activeUsers = 0;
  let conversions = 0;
  let conversionRate = 0;

  if (totals && totals.length >= 4) {
    sessions = parseFloat(totals[0]?.value ?? "0") || 0;
    activeUsers = parseFloat(totals[1]?.value ?? "0") || 0;
    conversions = parseFloat(totals[2]?.value ?? "0") || 0;
    conversionRate = parseFloat(totals[3]?.value ?? "0") * 100 || 0;
  } else if (rows.length > 0) {
    // Aggregate from rows if totals not provided
    for (const row of rows) {
      const vals = row.metricValues ?? [];
      sessions += parseFloat(vals[0]?.value ?? "0") || 0;
      activeUsers += parseFloat(vals[1]?.value ?? "0") || 0;
      conversions += parseFloat(vals[2]?.value ?? "0") || 0;
    }
    conversionRate = sessions > 0 ? (conversions / sessions) * 100 : 0;
  }

  return {
    sessions: Math.round(sessions),
    activeUsers: Math.round(activeUsers),
    conversions: Math.round(conversions),
    conversionRate: parseFloat(conversionRate.toFixed(2)),
    period,
  };
}
