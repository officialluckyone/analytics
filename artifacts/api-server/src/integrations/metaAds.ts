/**
 * Meta Ads (Facebook) integration using the Marketing API v19.0.
 *
 * Authentication:
 *  Meta Ads uses a long-lived access token — NOT OAuth.
 *  Per-client token in client_credentials.meta_access_token takes priority;
 *  falls back to the shared META_ACCESS_TOKEN environment secret.
 *
 * How to get a non-expiring token:
 *  Use a Meta System User token from Meta Business Manager → System Users.
 *  Graph API Explorer tokens expire every 60 days.
 *
 * Conversions:
 *  Meta reports conversions as typed "actions" (e.g. lead, purchase, contact).
 *  We request `actions` and `cost_per_action_type` and sum known lead/purchase
 *  action types. Accounts without conversion tracking will show 0.
 */

import type { DateRange } from "../lib/dateRange";

/** Conversion action types recognised as leads/purchases for CPL calculation. */
const CONVERSION_ACTION_TYPES = new Set([
  "lead",
  "purchase",
  "complete_registration",
  "contact",
  "submit_application",
  "schedule",
  "start_trial",
  "subscribe",
  "onsite_conversion.lead_grouped",
]);

export interface MetaAdsDailyRow {
  date: string;         // YYYY-MM-DD
  impressions: number;
  reach: number;
  clicks: number;
  spendUsd: number;
  cpm: number;
  ctr: number;          // 0–100 percent
  cpc: number;
  conversions: number;  // sum of recognised conversion action types
  cpl: number;          // cost per lead/conversion (USD)
}

export interface MetaAdsData {
  impressions: number;
  reach: number;
  clicks: number;
  spendUsd: number;
  cpc: number;
  cpm: number;
  ctr: number;          // 0–100 percent
  conversions: number;
  cpl: number;
  dailySeries: MetaAdsDailyRow[];
  period: DateRange;
}

const META_API_BASE = "https://graph.facebook.com/v19.0";

const INSIGHT_FIELDS = "impressions,reach,clicks,spend,cpc,cpm,ctr,actions";

function buildParams(
  period: DateRange,
  accessToken: string,
  extra?: Record<string, string>,
): URLSearchParams {
  return new URLSearchParams({
    time_range: JSON.stringify({ since: period.startDate, until: period.endDate }),
    fields: INSIGHT_FIELDS,
    level: "account",
    access_token: accessToken,
    ...extra,
  });
}

type MetaAction = { action_type: string; value: string };
type MetaInsightRow = Record<string, string> & { actions?: MetaAction[] };

async function fetchInsights(url: string): Promise<{
  data?: MetaInsightRow[];
  error?: { message?: string; code?: number };
}> {
  const response = await fetch(url);
  return (await response.json()) as {
    data?: MetaInsightRow[];
    error?: { message?: string; code?: number };
  };
}

function throwMetaError(json: { error?: { message?: string; code?: number } }, status?: number): never {
  const msg = json.error?.message ?? `HTTP ${status ?? "unknown"}`;
  const code = json.error?.code;
  if (code === 190 || (msg.toLowerCase().includes("token") && msg.toLowerCase().includes("invalid"))) {
    throw new Error(
      `Invalid Meta access token (code ${code ?? status}): ${msg}. ` +
        `Go to Client Settings and update the Meta access token.`,
    );
  }
  throw new Error(`Meta Ads API error: ${msg}`);
}

function parseConversions(actions?: MetaAction[]): number {
  if (!actions) return 0;
  return actions
    .filter((a) => CONVERSION_ACTION_TYPES.has(a.action_type))
    .reduce((sum, a) => sum + (parseFloat(a.value) || 0), 0);
}

function parseRow(row: MetaInsightRow): Omit<MetaAdsDailyRow, "date"> {
  const spendUsd = parseFloat(row.spend ?? "0") || 0;
  const conversions = parseConversions(row.actions);
  return {
    impressions: parseInt(row.impressions ?? "0", 10) || 0,
    reach: parseInt(row.reach ?? "0", 10) || 0,
    clicks: parseInt(row.clicks ?? "0", 10) || 0,
    spendUsd,
    cpc: parseFloat(row.cpc ?? "0") || 0,
    cpm: parseFloat(row.cpm ?? "0") || 0,
    ctr: parseFloat(row.ctr ?? "0") || 0,
    conversions: parseFloat(conversions.toFixed(2)),
    cpl: conversions > 0 ? parseFloat((spendUsd / conversions).toFixed(2)) : 0,
  };
}

export async function fetchMetaAdsData(
  accessToken: string,
  adAccountId: string,
  period: DateRange,
): Promise<MetaAdsData> {
  const accountId = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;

  // Run aggregate totals + daily series in parallel
  const [aggregateJson, dailyJson] = await Promise.all([
    fetchInsights(`${META_API_BASE}/${accountId}/insights?${buildParams(period, accessToken)}`),
    fetchInsights(`${META_API_BASE}/${accountId}/insights?${buildParams(period, accessToken, { time_increment: "1" })}`),
  ]);

  if (aggregateJson.error) throwMetaError(aggregateJson);
  if (dailyJson.error) throwMetaError(dailyJson);

  // ── Aggregate totals ──
  const totals = parseRow((aggregateJson.data?.[0] ?? {}) as MetaInsightRow);

  // ── Daily series ──
  const dailySeries: MetaAdsDailyRow[] = (dailyJson.data ?? [])
    .map((d) => ({ date: d.date_start ?? "", ...parseRow(d) }))
    .filter((r) => r.date)
    .sort((a, b) => a.date.localeCompare(b.date));

  return { ...totals, dailySeries, period };
}

// ── Raw daily data fetcher (for Raw Data tab) ─────────────────────────────────

export async function fetchMetaAdsRaw(
  accessToken: string,
  adAccountId: string,
  period: DateRange,
): Promise<MetaAdsDailyRow[]> {
  const data = await fetchMetaAdsData(accessToken, adAccountId, period);
  return data.dailySeries;
}
