/**
 * Meta Ads (Facebook) integration using the Marketing API v19.0.
 *
 * Authentication:
 *  Meta Ads uses a long-lived System User access token — NOT OAuth.
 *  Unlike Google, there is no OAuth flow for Meta Ads; the token is generated
 *  once in Meta Business Manager and stored as `metaAccessToken` in client_credentials.
 *
 * How to generate a System User token:
 *  1. Go to Meta Business Manager → Settings → System Users
 *     https://business.facebook.com/settings/system-users
 *  2. Create a System User (or use existing) and assign it to your Ad Account
 *     with "Analyst" or "Advertiser" role.
 *  3. Click "Generate New Token" → select your app → check these permissions:
 *     - ads_read
 *     - read_insights
 *  4. Copy the long-lived token (it does NOT expire for System Users).
 *  5. Store it via PUT /api/clients/:id with body:
 *     { "credentials": { "metaAccessToken": "<token>", "metaAdsAccountId": "act_<id>" } }
 *
 * The `metaAdsAccountId` must include the "act_" prefix (e.g. "act_123456789").
 * Find it in Meta Ads Manager → Account Settings.
 */

import type { DateRange } from "../lib/dateRange";

export interface MetaAdsData {
  impressions: number;
  reach: number;
  clicks: number;
  spendUsd: number;
  cpc: number;   // cost per click USD
  cpm: number;   // cost per 1000 impressions USD
  ctr: number;   // click-through rate 0–100 (percent)
  period: DateRange;
}

const META_API_BASE = "https://graph.facebook.com/v19.0";

function metaDatePreset(period: DateRange): URLSearchParams {
  const params = new URLSearchParams();
  params.set(
    "time_range",
    JSON.stringify({ since: period.startDate, until: period.endDate }),
  );
  params.set(
    "fields",
    "impressions,reach,clicks,spend,cpc,cpm,ctr",
  );
  params.set("level", "account");
  return params;
}

export async function fetchMetaAdsData(
  accessToken: string,
  adAccountId: string,
  period: DateRange,
): Promise<MetaAdsData> {
  // Ensure account ID has the required act_ prefix
  const accountId = adAccountId.startsWith("act_")
    ? adAccountId
    : `act_${adAccountId}`;

  const params = metaDatePreset(period);
  params.set("access_token", accessToken);

  const url = `${META_API_BASE}/${accountId}/insights?${params.toString()}`;
  const response = await fetch(url);

  const json = (await response.json()) as {
    data?: Array<{
      impressions?: string;
      reach?: string;
      clicks?: string;
      spend?: string;
      cpc?: string;
      cpm?: string;
      ctr?: string;
    }>;
    error?: { message?: string; code?: number; type?: string };
  };

  if (!response.ok || json.error) {
    const msg = json.error?.message ?? `HTTP ${response.status}`;
    const code = json.error?.code;
    if (code === 190 || (msg.toLowerCase().includes("token") && msg.toLowerCase().includes("invalid"))) {
      throw new Error(
        `Invalid Meta access token (code ${code ?? response.status}): ${msg}. ` +
        `Go to Client Settings and update the Meta System User Access Token.`,
      );
    }
    throw new Error(`Meta Ads API error: ${msg}`);
  }

  const row = json.data?.[0] ?? {};

  return {
    impressions: parseInt(row.impressions ?? "0", 10) || 0,
    reach: parseInt(row.reach ?? "0", 10) || 0,
    clicks: parseInt(row.clicks ?? "0", 10) || 0,
    spendUsd: parseFloat(row.spend ?? "0") || 0,
    cpc: parseFloat(row.cpc ?? "0") || 0,
    cpm: parseFloat(row.cpm ?? "0") || 0,
    ctr: parseFloat(row.ctr ?? "0") || 0,
    period,
  };
}
