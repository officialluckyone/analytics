/**
 * Analytics routes — platform data integration endpoints.
 *
 * All endpoints:
 *  - Require Clerk auth (requireAuth middleware)
 *  - Require the requesting user to have connected Google OAuth (for GA4/Ads/Sheets)
 *  - Accept ?period=weekly&date=YYYY-MM-DD  OR  ?period=monthly&month=YYYY-MM
 *  - Accept ?refresh=true to bypass the 15-minute in-memory cache
 *  - Return a structured { error, platform, message } on platform failure
 *    so one failing integration never crashes the full summary
 *
 * Endpoints:
 *  GET /api/clients/:id/analytics     — GA4 traffic + conversion data
 *  GET /api/clients/:id/google-ads    — Google Ads campaign metrics
 *  GET /api/clients/:id/meta-ads      — Meta Ads account metrics
 *  GET /api/clients/:id/webforms      — Google Sheets webform submissions
 *  GET /api/clients/:id/summary       — Aggregated cross-platform summary
 */

import { Router } from "express";
import { db } from "@workspace/db";
import { clientsTable, clientCredentialsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";
import { getAuthenticatedOAuth2Client } from "./auth";
import { parsePeriod } from "../lib/dateRange";
import { analyticsCache, cacheKey } from "../lib/cache";
import { fetchGA4Data } from "../integrations/ga4";
import { fetchGoogleAdsData } from "../integrations/googleAds";
import { fetchMetaAdsData } from "../integrations/metaAds";
import { fetchSheetsData } from "../integrations/sheets";

const router = Router({ mergeParams: true });

// ─── Helpers ────────────────────────────────────────────────────────────────

function platformError(platform: string, err: unknown) {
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
  return parsePeriod(period, date, month);
}

function shouldRefresh(query: Record<string, string | string[] | undefined>): boolean {
  return query.refresh === "true";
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
    if (cached) { res.json({ ...cached, cached: true }); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.ga4PropertyId) {
    res.status(422).json({
      error: true,
      platform: "ga4",
      message: "GA4 property ID not configured for this client. Set ga4PropertyId in credentials.",
    });
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  try {
    const auth = await getAuthenticatedOAuth2Client(userId);
    const data = await fetchGA4Data(auth, credentials.ga4PropertyId, period);
    analyticsCache.set(key, data);
    res.json(data);
  } catch (err) {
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
    if (cached) { res.json({ ...cached, cached: true }); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.googleAdsCustomerId) {
    res.status(422).json({
      error: true,
      platform: "google-ads",
      message: "Google Ads customer ID not configured for this client.",
    });
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  try {
    const auth = await getAuthenticatedOAuth2Client(userId);
    const data = await fetchGoogleAdsData(auth, credentials.googleAdsCustomerId, period);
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
    if (cached) { res.json({ ...cached, cached: true }); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.metaAccessToken || !credentials?.metaAdsAccountId) {
    res.status(422).json({
      error: true,
      platform: "meta-ads",
      message:
        "Meta Ads access token or account ID not configured. " +
        "See integration docs: PUT /api/clients/:id credentials.metaAccessToken + credentials.metaAdsAccountId",
    });
    return;
  }

  try {
    const data = await fetchMetaAdsData(
      credentials.metaAccessToken,
      credentials.metaAdsAccountId,
      period,
    );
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
    if (cached) { res.json({ ...cached, cached: true }); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.googleSheetId) {
    res.status(422).json({
      error: true,
      platform: "sheets",
      message: "Google Sheet ID not configured for this client.",
    });
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  try {
    const auth = await getAuthenticatedOAuth2Client(userId);
    const data = await fetchSheetsData(auth, credentials.googleSheetId, period);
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
    if (cached) { res.json({ ...cached, cached: true }); return; }
  }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  const userId = (req as AuthenticatedRequest).userId;

  // Fetch all four platforms in parallel — individual failures are captured, not thrown
  let auth: Awaited<ReturnType<typeof getAuthenticatedOAuth2Client>> | null = null;
  try {
    auth = await getAuthenticatedOAuth2Client(userId);
  } catch (err) {
    res.status(401).json({
      error: true,
      platform: "google-oauth",
      message: "Google account not connected. Please authenticate via /api/auth/google.",
    });
    return;
  }

  const [ga4Result, googleAdsResult, metaAdsResult, sheetsResult] =
    await Promise.allSettled([
      credentials?.ga4PropertyId
        ? fetchGA4Data(auth, credentials.ga4PropertyId, period)
        : Promise.reject(new Error("GA4 property ID not configured")),

      credentials?.googleAdsCustomerId
        ? fetchGoogleAdsData(auth, credentials.googleAdsCustomerId, period)
        : Promise.reject(new Error("Google Ads customer ID not configured")),

      credentials?.metaAccessToken && credentials?.metaAdsAccountId
        ? fetchMetaAdsData(credentials.metaAccessToken, credentials.metaAdsAccountId, period)
        : Promise.reject(new Error("Meta Ads token or account ID not configured")),

      credentials?.googleSheetId
        ? fetchSheetsData(auth, credentials.googleSheetId, period)
        : Promise.reject(new Error("Google Sheet ID not configured")),
    ]);

  // Extract values (null on failure)
  const ga4 = ga4Result.status === "fulfilled" ? ga4Result.value : null;
  const googleAds = googleAdsResult.status === "fulfilled" ? googleAdsResult.value : null;
  const metaAds = metaAdsResult.status === "fulfilled" ? metaAdsResult.value : null;
  const sheets = sheetsResult.status === "fulfilled" ? sheetsResult.value : null;

  // Aggregate summary metrics
  const totalTraffic = ga4?.sessions ?? 0;
  const ga4Conversions = ga4?.conversions ?? 0;
  const webformLeads = sheets?.total ?? 0;
  const totalConversions = ga4Conversions + webformLeads;
  const conversionRate = totalTraffic > 0 ? (totalConversions / totalTraffic) * 100 : 0;
  const googleAdsSpend = googleAds?.spendUsd ?? 0;
  const metaAdsSpend = metaAds?.spendUsd ?? 0;
  const totalAdSpend = googleAdsSpend + metaAdsSpend;
  const costPerLead = totalConversions > 0 ? totalAdSpend / totalConversions : 0;

  const summary = {
    period,
    client: { id: client.id, name: client.name },
    // Key metrics
    totalTraffic,
    totalConversions,
    conversionRate: parseFloat(conversionRate.toFixed(2)),
    totalAdSpend: parseFloat(totalAdSpend.toFixed(2)),
    costPerLead: parseFloat(costPerLead.toFixed(2)),
    // Platform breakdowns
    ga4: ga4 ?? platformError("ga4", (ga4Result as PromiseRejectedResult).reason),
    googleAds: googleAds ?? platformError("google-ads", (googleAdsResult as PromiseRejectedResult).reason),
    metaAds: metaAds ?? platformError("meta-ads", (metaAdsResult as PromiseRejectedResult).reason),
    webforms: sheets ?? platformError("sheets", (sheetsResult as PromiseRejectedResult).reason),
  };

  analyticsCache.set(key, summary);
  res.json(summary);
});

export default router;
