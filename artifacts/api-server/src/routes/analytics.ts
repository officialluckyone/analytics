/**
 * Analytics routes — platform data integration endpoints.
 *
 * All endpoints:
 *  - Require Clerk auth (requireAuth middleware)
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
import type { OAuth2Client } from "google-auth-library";
import { requireAuth } from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";
import { getAuthenticatedOAuth2Client } from "./auth";
import { parsePeriod } from "../lib/dateRange";
import { analyticsCache, cacheKey } from "../lib/cache";
import { fetchGA4Data, type GA4Data } from "../integrations/ga4";
import { fetchGoogleAdsData, type GoogleAdsData } from "../integrations/googleAds";
import { fetchMetaAdsData, type MetaAdsData } from "../integrations/metaAds";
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
  return parsePeriod(period, date, month);
}

function shouldRefresh(query: Record<string, string | string[] | undefined>): boolean {
  return query.refresh === "true";
}

/** Wrap a cached payload with cached:true so the schema field is always populated on hits. */
function withCachedFlag(payload: unknown): Record<string, unknown> {
  return { ...(payload as Record<string, unknown>), cached: true };
}

/** Try to get an authenticated OAuth2 client. Returns the client or a structured error. */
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
    res.status(422).json(platformError("ga4", "GA4 property ID not configured for this client. Set ga4PropertyId in credentials."));
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) {
    res.status(502).json(authResult.authError);
    return;
  }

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
  if ("authError" in authResult) {
    res.status(502).json(authResult.authError);
    return;
  }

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

  // Per-client token takes priority; fall back to shared server-wide secret
  const metaToken = credentials?.metaAccessToken || process.env.META_ACCESS_TOKEN;
  if (!metaToken || !credentials?.metaAdsAccountId) {
    res.status(422).json(
      platformError(
        "meta-ads",
        "Meta Ads access token or account ID not configured. " +
          "Set the META_ACCESS_TOKEN secret or add a token in Client Settings.",
      ),
    );
    return;
  }

  try {
    const data = await fetchMetaAdsData(
      metaToken,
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
  if ("authError" in authResult) {
    res.status(502).json(authResult.authError);
    return;
  }

  try {
    const data = await fetchSheetsData(authResult.auth, credentials.googleSheetId, period);
    analyticsCache.set(key, data);
    res.json(data);
  } catch (err) {
    res.status(502).json(platformError("sheets", err));
  }
});

// ─── GET /summary ─────────────────────────────────────────────────────────────
//
// Calls all four platforms in parallel via Promise.allSettled.
// Missing Google OAuth is treated as a per-platform structured error for
// GA4 / Google Ads / Sheets — it NEVER returns a top-level 401 or crashes
// the whole response. Meta Ads uses its own token, so it is always attempted
// independently regardless of Google OAuth status.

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

  // Attempt to get Google OAuth. Failure is captured as a typed error payload —
  // it propagates to the three Google-backed platforms but never blocks the summary.
  const authResult = await tryGetAuth(userId);
  const googleOAuthError: PlatformErrorPayload | null =
    "authError" in authResult ? authResult.authError : null;
  const auth = "auth" in authResult ? authResult.auth : null;

  // Build per-platform promises. Missing config / missing OAuth → rejected promise.
  // Actual API calls can also reject with errors. All rejections are caught by
  // Promise.allSettled and converted to inline PlatformErrorPayload objects below.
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

  // Meta Ads: per-client token takes priority; fall back to shared server-wide secret
  const metaTokenForSummary = credentials?.metaAccessToken || process.env.META_ACCESS_TOKEN;
  const metaAdsPromise: Promise<MetaAdsData> =
    !metaTokenForSummary || !credentials?.metaAdsAccountId
      ? Promise.reject(new Error("Meta Ads token or account ID not configured"))
      : fetchMetaAdsData(metaTokenForSummary, credentials.metaAdsAccountId, period);

  const sheetsPromise: Promise<SheetsData> = googleOAuthError
    ? Promise.reject(new Error(googleOAuthError.message))
    : !credentials?.googleSheetId
      ? Promise.reject(new Error("Google Sheet ID not configured"))
      : fetchSheetsData(auth!, credentials.googleSheetId, period);

  const [ga4Result, googleAdsResult, metaAdsResult, sheetsResult] = await Promise.allSettled([
    ga4Promise,
    googleAdsPromise,
    metaAdsPromise,
    sheetsPromise,
  ]);

  // Extract fulfilled values or produce structured per-platform errors
  const ga4 = ga4Result.status === "fulfilled" ? ga4Result.value : null;
  const googleAds = googleAdsResult.status === "fulfilled" ? googleAdsResult.value : null;
  const metaAds = metaAdsResult.status === "fulfilled" ? metaAdsResult.value : null;
  const sheets = sheetsResult.status === "fulfilled" ? sheetsResult.value : null;

  // Aggregate summary metrics (use 0 for any missing platform)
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
    totalTraffic,
    totalConversions,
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

export default router;
