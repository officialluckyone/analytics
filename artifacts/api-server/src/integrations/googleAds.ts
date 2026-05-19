/**
 * Google Ads API integration using the REST API v17.
 *
 * Requires:
 *  - GOOGLE_ADS_DEVELOPER_TOKEN secret
 *  - GOOGLE_ADS_MANAGER_CUSTOMER_ID secret (optional — MCC accounts only)
 *  - googleAdsCustomerId in client_credentials (10-digit, no dashes)
 *  - Google OAuth tokens with https://www.googleapis.com/auth/adwords scope
 *
 * Returns:
 *  - Aggregate totals (backward-compatible)
 *  - campaignList: per-campaign breakdown
 *  - dailySeries: daily spend/click/conversion time-series
 */

import type { OAuth2Client } from "google-auth-library";
import type { DateRange } from "../lib/dateRange";

export interface GoogleAdsCampaign {
  id: string;
  name: string;
  spendUsd: number;
  impressions: number;
  clicks: number;
  ctr: number;          // 0–100 percent
  cpc: number;          // USD
  conversions: number;
  conversionRate: number; // 0–100 percent
  cpl: number;          // cost per lead/conversion, USD
}

export interface GoogleAdsDailyRow {
  date: string;         // YYYY-MM-DD
  spendUsd: number;
  impressions: number;
  cpm: number;          // cost per thousand impressions USD
  clicks: number;
  ctr: number;          // 0–100 percent
  cpc: number;          // USD
  conversions: number;
  costPerConversion: number;
}

/** Simplified daily spend row matching the original spec contract. */
export interface GoogleAdsDailySpend {
  date: string;
  spendUsd: number;
}

export interface GoogleAdsData {
  clicks: number;
  impressions: number;
  spendUsd: number;
  cpc: number;
  cpm: number;
  ctr: number;
  conversions: number;
  conversionRate: number; // 0–100 percent
  costPerConversion: number;
  campaigns: number;           // total campaign count (backward compat)
  campaignList: GoogleAdsCampaign[]; // per-campaign breakdown array
  dailySeries: GoogleAdsDailyRow[];  // full daily metrics
  dailySpend: GoogleAdsDailySpend[]; // spec-aligned alias (date + spendUsd only)
  period: DateRange;
}

const ADS_API_BASE = "https://googleads.googleapis.com/v17";

function getHeaders(token: string, developerToken: string, managerCustomerId?: string): Record<string, string> {
  const h: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "developer-token": developerToken,
    "Content-Type": "application/json",
  };
  if (managerCustomerId) h["login-customer-id"] = managerCustomerId;
  return h;
}

async function runGaqlQuery(
  customerId: string,
  query: string,
  headers: Record<string, string>,
): Promise<unknown[]> {
  const response = await fetch(
    `${ADS_API_BASE}/customers/${customerId}/googleAds:search`,
    { method: "POST", headers, body: JSON.stringify({ query }) },
  );
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Google Ads API error ${response.status}: ${body.slice(0, 500)}`);
  }
  const data = (await response.json()) as { results?: unknown[] };
  return data.results ?? [];
}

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

  const customerId = customerIdRaw.replace(/-/g, "");
  const managerCustomerId = process.env.GOOGLE_ADS_MANAGER_CUSTOMER_ID?.replace(/-/g, "");
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error("Failed to get Google access token for Ads API");

  const headers = getHeaders(token, developerToken, managerCustomerId);
  const dateFilter = `segments.date BETWEEN '${period.startDate}' AND '${period.endDate}'`;

  // Run campaign totals and daily totals in parallel
  const [campaignResults, dailyResults] = await Promise.all([
    runGaqlQuery(customerId, `
      SELECT
        campaign.id,
        campaign.name,
        metrics.clicks,
        metrics.impressions,
        metrics.cost_micros,
        metrics.ctr,
        metrics.conversions,
        metrics.cost_per_conversion
      FROM campaign
      WHERE ${dateFilter}
        AND campaign.status != 'REMOVED'
      ORDER BY metrics.cost_micros DESC
    `, headers),
    runGaqlQuery(customerId, `
      SELECT
        segments.date,
        metrics.clicks,
        metrics.impressions,
        metrics.cost_micros,
        metrics.ctr,
        metrics.conversions,
        metrics.cost_per_conversion
      FROM campaign
      WHERE ${dateFilter}
        AND campaign.status != 'REMOVED'
      ORDER BY segments.date ASC
    `, headers),
  ]);

  // ── Parse campaign rows ──
  type CampaignRow = {
    campaign?: { id?: string; name?: string };
    metrics?: {
      clicks?: string; impressions?: string; costMicros?: string;
      ctr?: string; conversions?: string; costPerConversion?: string;
    };
  };

  const campaignMap = new Map<string, GoogleAdsCampaign>();

  for (const raw of campaignResults as CampaignRow[]) {
    const id = raw.campaign?.id ?? "";
    const name = raw.campaign?.name ?? "Unknown Campaign";
    const clicks = parseInt(raw.metrics?.clicks ?? "0", 10) || 0;
    const impressions = parseInt(raw.metrics?.impressions ?? "0", 10) || 0;
    const costMicros = parseInt(raw.metrics?.costMicros ?? "0", 10) || 0;
    const ctrRaw = parseFloat(raw.metrics?.ctr ?? "0") || 0;
    const conversions = parseFloat(raw.metrics?.conversions ?? "0") || 0;
    const spendUsd = costMicros / 1_000_000;
    const cpc = clicks > 0 ? spendUsd / clicks : 0;
    const ctr = ctrRaw * 100;
    const conversionRate = clicks > 0 ? (conversions / clicks) * 100 : 0;
    const cpl = conversions > 0 ? spendUsd / conversions : 0;

    const existing = campaignMap.get(id);
    if (existing) {
      existing.spendUsd += spendUsd;
      existing.impressions += impressions;
      existing.clicks += clicks;
      existing.conversions += conversions;
    } else if (impressions > 0 || clicks > 0 || spendUsd > 0) {
      campaignMap.set(id, {
        id, name,
        spendUsd: parseFloat(spendUsd.toFixed(2)),
        impressions, clicks,
        ctr: parseFloat(ctr.toFixed(4)),
        cpc: parseFloat(cpc.toFixed(4)),
        conversions: parseFloat(conversions.toFixed(2)),
        conversionRate: parseFloat(conversionRate.toFixed(4)),
        cpl: parseFloat(cpl.toFixed(2)),
      });
    }
  }

  const campaignList = Array.from(campaignMap.values())
    .sort((a, b) => b.spendUsd - a.spendUsd);

  // ── Parse daily rows ──
  type DailyRow = {
    segments?: { date?: string };
    metrics?: {
      clicks?: string; impressions?: string; costMicros?: string;
      ctr?: string; conversions?: string; costPerConversion?: string;
    };
  };

  // Accumulate raw totals per date; derive computed metrics only after full aggregation
  type DailyAccumulator = { date: string; spendUsd: number; impressions: number; clicks: number; conversions: number };
  const dailyMap = new Map<string, DailyAccumulator>();

  for (const raw of dailyResults as DailyRow[]) {
    const date = raw.segments?.date ?? "";
    if (!date) continue;
    const clicks = parseInt(raw.metrics?.clicks ?? "0", 10) || 0;
    const impressions = parseInt(raw.metrics?.impressions ?? "0", 10) || 0;
    const costMicros = parseInt(raw.metrics?.costMicros ?? "0", 10) || 0;
    const conversions = parseFloat(raw.metrics?.conversions ?? "0") || 0;
    const spendUsd = costMicros / 1_000_000;

    const existing = dailyMap.get(date);
    if (existing) {
      existing.spendUsd += spendUsd;
      existing.impressions += impressions;
      existing.clicks += clicks;
      existing.conversions += conversions;
    } else {
      dailyMap.set(date, { date, spendUsd, impressions, clicks, conversions });
    }
  }

  // Compute all derived metrics from aggregated date-level totals
  const dailySeries: GoogleAdsDailyRow[] = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => {
      const ctr = r.impressions > 0 ? (r.clicks / r.impressions) * 100 : 0;
      const cpc = r.clicks > 0 ? r.spendUsd / r.clicks : 0;
      const cpm = r.impressions > 0 ? (r.spendUsd / r.impressions) * 1000 : 0;
      const costPerConversion = r.conversions > 0 ? r.spendUsd / r.conversions : 0;
      return {
        date: r.date,
        spendUsd: parseFloat(r.spendUsd.toFixed(2)),
        impressions: r.impressions,
        cpm: parseFloat(cpm.toFixed(4)),
        clicks: r.clicks,
        ctr: parseFloat(ctr.toFixed(4)),
        cpc: parseFloat(cpc.toFixed(4)),
        conversions: parseFloat(r.conversions.toFixed(2)),
        costPerConversion: parseFloat(costPerConversion.toFixed(2)),
      };
    });

  // ── Aggregate totals ──
  let totalClicks = 0, totalImpressions = 0, totalSpendUsd = 0, totalConversions = 0;
  for (const c of campaignList) {
    totalClicks += c.clicks;
    totalImpressions += c.impressions;
    totalSpendUsd += c.spendUsd;
    totalConversions += c.conversions;
  }

  const cpc = totalClicks > 0 ? totalSpendUsd / totalClicks : 0;
  const cpm = totalImpressions > 0 ? (totalSpendUsd / totalImpressions) * 1000 : 0;
  const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
  const conversionRate = totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;
  const costPerConversion = totalConversions > 0 ? totalSpendUsd / totalConversions : 0;

  return {
    clicks: totalClicks,
    impressions: totalImpressions,
    spendUsd: parseFloat(totalSpendUsd.toFixed(2)),
    cpc: parseFloat(cpc.toFixed(4)),
    cpm: parseFloat(cpm.toFixed(4)),
    ctr: parseFloat(ctr.toFixed(4)),
    conversions: parseFloat(totalConversions.toFixed(2)),
    conversionRate: parseFloat(conversionRate.toFixed(4)),
    costPerConversion: parseFloat(costPerConversion.toFixed(2)),
    campaigns: campaignList.length,
    campaignList,
    dailySeries,
    dailySpend: dailySeries.map((r) => ({ date: r.date, spendUsd: r.spendUsd })),
    period,
  };
}

// ── Raw daily data fetcher (for Raw Data tab) ─────────────────────────────────

export async function fetchGoogleAdsRaw(
  auth: OAuth2Client,
  customerIdRaw: string,
  period: DateRange,
): Promise<GoogleAdsDailyRow[]> {
  const data = await fetchGoogleAdsData(auth, customerIdRaw, period);
  return data.dailySeries;
}
