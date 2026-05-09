/**
 * Google Ads API integration using the REST API v17.
 *
 * Requires:
 *  - GOOGLE_ADS_DEVELOPER_TOKEN secret — request at:
 *    https://developers.google.com/google-ads/api/docs/get-started/dev-token
 *    A basic-access token is sufficient for production accounts.
 *  - GOOGLE_ADS_MANAGER_CUSTOMER_ID secret (optional) — only needed if the
 *    OAuth account is a Google Ads Manager (MCC) account, not a direct account.
 *  - googleAdsCustomerId in client_credentials (10-digit customer ID, no dashes)
 *  - Google OAuth tokens with the `https://www.googleapis.com/auth/adwords` scope
 *
 * GAQL query fetches campaign-level metrics and aggregates to totals.
 */

import type { OAuth2Client } from "google-auth-library";
import type { DateRange } from "../lib/dateRange";

export interface GoogleAdsData {
  clicks: number;
  impressions: number;
  spendUsd: number;
  cpc: number;       // cost per click in USD
  cpm: number;       // cost per thousand impressions in USD
  ctr: number;       // click-through rate 0–100 (percent)
  campaigns: number; // number of campaigns with data
  period: DateRange;
}

const ADS_API_BASE = "https://googleads.googleapis.com/v17";

export async function fetchGoogleAdsData(
  auth: OAuth2Client,
  customerIdRaw: string,
  period: DateRange,
): Promise<GoogleAdsData> {
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!developerToken) {
    throw new Error(
      "GOOGLE_ADS_DEVELOPER_TOKEN is not set. " +
        "Request a developer token at https://developers.google.com/google-ads/api/docs/get-started/dev-token",
    );
  }

  // Strip dashes from customer ID (users may copy-paste "123-456-7890")
  const customerId = customerIdRaw.replace(/-/g, "");
  const managerCustomerId = process.env.GOOGLE_ADS_MANAGER_CUSTOMER_ID?.replace(
    /-/g,
    "",
  );

  const { token } = await auth.getAccessToken();
  if (!token) throw new Error("Failed to get Google access token for Ads API");

  const query = `
    SELECT
      campaign.id,
      campaign.name,
      metrics.clicks,
      metrics.impressions,
      metrics.cost_micros,
      metrics.ctr
    FROM campaign
    WHERE segments.date BETWEEN '${period.startDate}' AND '${period.endDate}'
      AND campaign.status != 'REMOVED'
  `;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "developer-token": developerToken,
    "Content-Type": "application/json",
  };

  // If accessing via a manager account, include the login-customer-id header
  if (managerCustomerId) {
    headers["login-customer-id"] = managerCustomerId;
  }

  const response = await fetch(
    `${ADS_API_BASE}/customers/${customerId}/googleAds:search`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ query }),
    },
  );

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Google Ads API error ${response.status}: ${errorBody.slice(0, 500)}`,
    );
  }

  const data = (await response.json()) as {
    results?: Array<{
      metrics?: {
        clicks?: string;
        impressions?: string;
        costMicros?: string;
        ctr?: string;
      };
    }>;
  };

  let totalClicks = 0;
  let totalImpressions = 0;
  let totalCostMicros = 0;
  let campaignCount = 0;

  for (const row of data.results ?? []) {
    const m = row.metrics ?? {};
    totalClicks += parseInt(m.clicks ?? "0", 10) || 0;
    totalImpressions += parseInt(m.impressions ?? "0", 10) || 0;
    totalCostMicros += parseInt(m.costMicros ?? "0", 10) || 0;
    if ((parseInt(m.impressions ?? "0", 10) || 0) > 0) campaignCount++;
  }

  const spendUsd = totalCostMicros / 1_000_000;
  const cpc = totalClicks > 0 ? spendUsd / totalClicks : 0;
  const cpm = totalImpressions > 0 ? (spendUsd / totalImpressions) * 1000 : 0;
  const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;

  return {
    clicks: totalClicks,
    impressions: totalImpressions,
    spendUsd: parseFloat(spendUsd.toFixed(2)),
    cpc: parseFloat(cpc.toFixed(4)),
    cpm: parseFloat(cpm.toFixed(4)),
    ctr: parseFloat(ctr.toFixed(4)),
    campaigns: campaignCount,
    period,
  };
}
