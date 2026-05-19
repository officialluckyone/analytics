/**
 * Analytics routes — platform data integration endpoints.
 *
 * All endpoints:
 *  - Require Clerk auth (requireAuth middleware)
 *  - Accept flexible period params (see parsePeriodFromQuery)
 *  - Accept ?refresh=true to bypass the 15-minute in-memory cache
 *  - Return a structured { error, platform, message } on platform failure
 *
 * Standard endpoints (backward-compatible):
 *  GET /api/clients/:id/analytics     — GA4 traffic + conversion data (now includes dailyByChannel, phoneCalls)
 *  GET /api/clients/:id/google-ads    — Google Ads (now includes campaignList + dailySeries)
 *  GET /api/clients/:id/meta-ads      — Meta Ads (now includes dailySeries)
 *  GET /api/clients/:id/webforms      — Google Sheets webform submissions
 *  GET /api/clients/:id/summary       — Aggregated cross-platform summary
 *
 * Raw data endpoints:
 *  GET /api/clients/:id/raw/ga4-traffic  — Row-level GA4 traffic (date, channel, source/medium, sessions, users, keyEvents)
 *  GET /api/clients/:id/raw/ga4-events   — Row-level GA4 key events (date, eventName, channel, users, keyEvents)
 *  GET /api/clients/:id/raw/google-ads   — Daily Google Ads rows (date, cost, impressions, clicks, ctr, cpc, conv, cpl)
 *  GET /api/clients/:id/raw/meta-ads     — Daily Meta Ads rows (date, spend, impressions, cpm, clicks, ctr, cpc)
 *
 * Period params accepted by all endpoints:
 *  ?period=weekly&date=YYYY-MM-DD
 *  ?period=monthly&month=YYYY-MM
 *  ?period=last4weeks | last12weeks | last6months | last12months
 *  ?period=custom&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 */

import { Router } from "express";
import { db } from "@workspace/db";
import { clientsTable, clientCredentialsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { OAuth2Client } from "google-auth-library";
import { requireAuth } from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";
import { getAuthenticatedOAuth2Client } from "./auth";
import { parsePeriod } from "../lib/dateRange";
import { analyticsCache, cacheKey } from "../lib/cache";
import {
  fetchGA4Data,
  fetchGA4TrafficRaw,
  fetchGA4EventsRaw,
  type GA4Data,
} from "../integrations/ga4";
import {
  fetchGoogleAdsData,
  fetchGoogleAdsRaw,
  type GoogleAdsData,
} from "../integrations/googleAds";
import {
  fetchMetaAdsData,
  fetchMetaAdsRaw,
  type MetaAdsData,
} from "../integrations/metaAds";
import { fetchSheetsData, type SheetsData } from "../integrations/sheets";

const router = Router({ mergeParams: true });

// ─── Helpers ────────────────────────────────────────────────────────────────

interface PlatformErrorPayload {
  error: true;
  platform: string;
  message: string;
}

function platformError(platform: string, err: unknown): PlatformErrorPayload {
  const message = err instanceof Error ? err.message : String(err);
  return { error: true, platform, message };
}

async function getClientWithCreds(clientId: number) {
  const [client] = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.id, clientId))
    .limit(1);
  if (!client) return { client: null, credentials: null };

  const [credentials] = await db
    .select()
    .from(clientCredentialsTable)
    .where(eq(clientCredentialsTable.clientId, clientId))
    .limit(1);

  return { client, credentials: credentials ?? null };
}

function parseClientId(raw: string): number | null {
  const id = parseInt(raw, 10);
  return isNaN(id) ? null : id;
}

function parsePeriodFromQuery(query: Record<string, string | string[] | undefined>) {
  const period = String(query.period ?? "weekly");
  const date = query.date ? String(query.date) : undefined;
  const month = query.month ? String(query.month) : undefined;
  const startDate = query.startDate ? String(query.startDate) : undefined;
  const endDate = query.endDate ? String(query.endDate) : undefined;
  return parsePeriod(period, date, month, startDate, endDate);
}

function shouldRefresh(query: Record<string, string | string[] | undefined>): boolean {
  return query.refresh === "true";
}

function withCachedFlag(payload: unknown): Record<string, unknown> {
  return { ...(payload as Record<string, unknown>), cached: true };
}

async function tryGetAuth(
  userId: string,
): Promise<{ auth: OAuth2Client } | { authError: PlatformErrorPayload }> {
  try {
    const auth = await getAuthenticatedOAuth2Client(userId);
    return { auth };
  } catch (err) {
    return {
      authError: platformError(
        "google-oauth",
        err instanceof Error
          ? `Google account not connected: ${err.message}. Authenticate via /api/auth/google.`
          : "Google account not connected. Authenticate via /api/auth/google.",
      ),
    };
  }
}

function resolveMetaToken(credentials: { metaAccessToken?: string | null } | null): string | null {
  return credentials?.metaAccessToken || process.env.META_ACCESS_TOKEN || null;
}

// ─── GET /analytics ──────────────────────────────────────────────────────────

router.get("/analytics", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const key = cacheKey("analytics", clientId, period.startDate, period.endDate);
  if (!shouldRefresh(req.query as Record<string, string>)) {
    const cached = analyticsCache.get(key);
    if (cached) { res.json(withCachedFlag(cached)); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.ga4PropertyId) {
    res.status(422).json(platformError("ga4", "GA4 property ID not configured for this client."));
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) { res.status(502).json(authResult.authError); return; }

  try {
    const data = await fetchGA4Data(authResult.auth, credentials.ga4PropertyId, period);
    analyticsCache.set(key, data);
    res.json(data);
  } catch (err) {
    console.error("[ga4] fetchGA4Data error:", err instanceof Error ? err.message : err);
    res.status(502).json(platformError("ga4", err));
  }
});

// ─── GET /google-ads ──────────────────────────────────────────────────────────

router.get("/google-ads", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const key = cacheKey("google-ads", clientId, period.startDate, period.endDate);
  if (!shouldRefresh(req.query as Record<string, string>)) {
    const cached = analyticsCache.get(key);
    if (cached) { res.json(withCachedFlag(cached)); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.googleAdsCustomerId) {
    res.status(422).json(platformError("google-ads", "Google Ads customer ID not configured for this client."));
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) { res.status(502).json(authResult.authError); return; }

  try {
    const data = await fetchGoogleAdsData(authResult.auth, credentials.googleAdsCustomerId, period);
    analyticsCache.set(key, data);
    res.json(data);
  } catch (err) {
    res.status(502).json(platformError("google-ads", err));
  }
});

// ─── GET /meta-ads ────────────────────────────────────────────────────────────

router.get("/meta-ads", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const key = cacheKey("meta-ads", clientId, period.startDate, period.endDate);
  if (!shouldRefresh(req.query as Record<string, string>)) {
    const cached = analyticsCache.get(key);
    if (cached) { res.json(withCachedFlag(cached)); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  const metaToken = resolveMetaToken(credentials);
  if (!metaToken || !credentials?.metaAdsAccountId) {
    res.status(422).json(
      platformError("meta-ads", "Meta Ads token or account ID not configured. Set the META_ACCESS_TOKEN secret or add a token in Client Settings."),
    );
    return;
  }

  try {
    const data = await fetchMetaAdsData(metaToken, credentials.metaAdsAccountId, period);
    analyticsCache.set(key, data);
    res.json(data);
  } catch (err) {
    res.status(502).json(platformError("meta-ads", err));
  }
});

// ─── GET /webforms ────────────────────────────────────────────────────────────

router.get("/webforms", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const key = cacheKey("webforms", clientId, period.startDate, period.endDate);
  if (!shouldRefresh(req.query as Record<string, string>)) {
    const cached = analyticsCache.get(key);
    if (cached) { res.json(withCachedFlag(cached)); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.googleSheetId) {
    res.status(422).json(platformError("sheets", "Google Sheet ID not configured for this client."));
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) { res.status(502).json(authResult.authError); return; }

  try {
    const data = await fetchSheetsData(authResult.auth, credentials.googleSheetId, period);
    analyticsCache.set(key, data);
    res.json(data);
  } catch (err) {
    res.status(502).json(platformError("sheets", err));
  }
});

// ─── GET /summary ─────────────────────────────────────────────────────────────

router.get("/summary", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const key = cacheKey("summary", clientId, period.startDate, period.endDate);
  if (!shouldRefresh(req.query as Record<string, string>)) {
    const cached = analyticsCache.get(key);
    if (cached) { res.json(withCachedFlag(cached)); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  const googleOAuthError: PlatformErrorPayload | null =
    "authError" in authResult ? authResult.authError : null;
  const auth = "auth" in authResult ? authResult.auth : null;

  const ga4Promise: Promise<GA4Data> = googleOAuthError
    ? Promise.reject(new Error(googleOAuthError.message))
    : !credentials?.ga4PropertyId
      ? Promise.reject(new Error("GA4 property ID not configured"))
      : fetchGA4Data(auth!, credentials.ga4PropertyId, period);

  const googleAdsPromise: Promise<GoogleAdsData> = googleOAuthError
    ? Promise.reject(new Error(googleOAuthError.message))
    : !credentials?.googleAdsCustomerId
      ? Promise.reject(new Error("Google Ads customer ID not configured"))
      : fetchGoogleAdsData(auth!, credentials.googleAdsCustomerId, period);

  const metaToken = resolveMetaToken(credentials);
  const metaAdsPromise: Promise<MetaAdsData> =
    !metaToken || !credentials?.metaAdsAccountId
      ? Promise.reject(new Error("Meta Ads token or account ID not configured"))
      : fetchMetaAdsData(metaToken, credentials.metaAdsAccountId, period);

  const sheetsPromise: Promise<SheetsData> = googleOAuthError
    ? Promise.reject(new Error(googleOAuthError.message))
    : !credentials?.googleSheetId
      ? Promise.reject(new Error("Google Sheet ID not configured"))
      : fetchSheetsData(auth!, credentials.googleSheetId, period);

  const [ga4Result, googleAdsResult, metaAdsResult, sheetsResult] = await Promise.allSettled([
    ga4Promise, googleAdsPromise, metaAdsPromise, sheetsPromise,
  ]);

  const ga4 = ga4Result.status === "fulfilled" ? ga4Result.value : null;
  const googleAds = googleAdsResult.status === "fulfilled" ? googleAdsResult.value : null;
  const metaAds = metaAdsResult.status === "fulfilled" ? metaAdsResult.value : null;
  const sheets = sheetsResult.status === "fulfilled" ? sheetsResult.value : null;

  // Summary metrics — use phoneCalls + webformConversions from GA4 when available
  const totalTraffic = ga4?.sessions ?? 0;
  const phoneCalls = ga4?.phoneCalls ?? 0;
  const webformLeads = sheets?.total ?? 0;
  const ga4KeyEvents = ga4?.conversions ?? 0;
  const totalConversions = ga4KeyEvents + webformLeads;
  const conversionRate = totalTraffic > 0 ? (totalConversions / totalTraffic) * 100 : 0;
  const googleAdsSpend = googleAds?.spendUsd ?? 0;
  const metaAdsSpend = metaAds?.spendUsd ?? 0;
  const totalAdSpend = googleAdsSpend + metaAdsSpend;
  const costPerLead = totalConversions > 0 ? totalAdSpend / totalConversions : 0;

  const summary = {
    period,
    client: { id: client.id, name: client.name },
    totalTraffic,
    totalConversions,
    phoneCalls,
    webformLeads,
    conversionRate: parseFloat(conversionRate.toFixed(2)),
    totalAdSpend: parseFloat(totalAdSpend.toFixed(2)),
    costPerLead: parseFloat(costPerLead.toFixed(2)),
    ga4: ga4 ?? platformError("ga4", (ga4Result as PromiseRejectedResult).reason),
    googleAds: googleAds ?? platformError("google-ads", (googleAdsResult as PromiseRejectedResult).reason),
    metaAds: metaAds ?? platformError("meta-ads", (metaAdsResult as PromiseRejectedResult).reason),
    webforms: sheets ?? platformError("sheets", (sheetsResult as PromiseRejectedResult).reason),
  };

  analyticsCache.set(key, summary);
  res.json(summary);
});

// ─── Raw Data Endpoints ───────────────────────────────────────────────────────

// Shared helper for raw endpoints (no caching — raw data is large & less frequently accessed)
async function requireGoogleAuth(req: Parameters<typeof tryGetAuth>[0], res: { status: (n: number) => { json: (b: unknown) => void } }): Promise<OAuth2Client | null> {
  const authResult = await tryGetAuth(req as string);
  if ("authError" in authResult) {
    res.status(502).json(authResult.authError);
    return null;
  }
  return authResult.auth;
}

router.get("/raw/ga4-traffic", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }
  if (!credentials?.ga4PropertyId) {
    res.status(422).json(platformError("ga4", "GA4 property ID not configured.")); return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) { res.status(502).json(authResult.authError); return; }

  try {
    const rows = await fetchGA4TrafficRaw(authResult.auth, credentials.ga4PropertyId, period);
    res.json({ rows, period });
  } catch (err) {
    res.status(502).json(platformError("ga4", err));
  }
});

router.get("/raw/ga4-events", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }
  if (!credentials?.ga4PropertyId) {
    res.status(422).json(platformError("ga4", "GA4 property ID not configured.")); return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) { res.status(502).json(authResult.authError); return; }

  try {
    const rows = await fetchGA4EventsRaw(authResult.auth, credentials.ga4PropertyId, period);
    res.json({ rows, period });
  } catch (err) {
    res.status(502).json(platformError("ga4", err));
  }
});

router.get("/raw/google-ads", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }
  if (!credentials?.googleAdsCustomerId) {
    res.status(422).json(platformError("google-ads", "Google Ads customer ID not configured.")); return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) { res.status(502).json(authResult.authError); return; }

  try {
    const rows = await fetchGoogleAdsRaw(authResult.auth, credentials.googleAdsCustomerId, period);
    res.json({ rows, period });
  } catch (err) {
    res.status(502).json(platformError("google-ads", err));
  }
});

router.get("/raw/meta-ads", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  const metaToken = resolveMetaToken(credentials);
  if (!metaToken || !credentials?.metaAdsAccountId) {
    res.status(422).json(platformError("meta-ads", "Meta Ads token or account ID not configured.")); return;
  }

  try {
    const rows = await fetchMetaAdsRaw(metaToken, credentials.metaAdsAccountId, period);
    res.json({ rows, period });
  } catch (err) {
    res.status(502).json(platformError("meta-ads", err));
  }
});

export default router;
