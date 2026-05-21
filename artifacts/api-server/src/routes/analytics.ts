/**
 * Analytics routes - platform data integration endpoints.
 *
 * All endpoints:
 *  - Require Clerk auth (requireAuth middleware)
 *  - Accept flexible period params (see parsePeriodFromQuery)
 *  - Accept ?refresh=true to bypass the 15-minute in-memory cache
 *  - Return a structured { error, platform, message } on platform failure
 *
 * Standard endpoints (backward-compatible):
 *  GET /api/clients/:id/analytics     - GA4 traffic + conversion data (now includes dailyByChannel, phoneCalls)
 *  GET /api/clients/:id/google-ads    - Google Ads (now includes campaignList + dailySeries)
 *  GET /api/clients/:id/meta-ads      - Meta Ads (now includes dailySeries)
 *  GET /api/clients/:id/webforms      - Google Sheets webform submissions
 *  GET /api/clients/:id/summary       - Aggregated cross-platform summary
 *
 * Raw data endpoints:
 *  GET /api/clients/:id/raw/ga4-traffic  - Row-level GA4 traffic (date, channel, source/medium, sessions, users, keyEvents)
 *  GET /api/clients/:id/raw/ga4-events   - Row-level GA4 key events (date, eventName, channel, users, keyEvents)
 *  GET /api/clients/:id/raw/google-ads   - Daily Google Ads rows (date, cost, impressions, clicks, ctr, cpc, conv, cpl)
 *  GET /api/clients/:id/raw/meta-ads     - Daily Meta Ads rows (date, spend, impressions, cpm, clicks, ctr, cpc)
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
import { requireAuth, userCanAccessClient } from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";
import type { Request, Response, NextFunction } from "express";
import { getWorkspaceOAuth2Client } from "./auth";
import { parsePeriod } from "../lib/dateRange";
import { analyticsCache, cacheKey } from "../lib/cache";
import {
  fetchGA4Data,
  fetchGA4TrafficRaw,
  fetchGA4EventsRaw,
  fetchGA4ConversionEventNames,
  type GA4Data,
  type GA4Settings,
  type ConversionCategory,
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

/**
 * Tiny in-process semaphore used to cap how many GA4 Data API calls we make
 * to Google concurrently. The dashboard fires ~12 weekly /analytics requests
 * in parallel when it first opens; without throttling, several of those will
 * fail with "Exhausted concurrent requests quota" because Google enforces a
 * strict concurrent-request limit per property. We keep the cap conservative
 * (4) so we stay well under the quota even when multiple dashboard tabs are
 * open at once. Requests are queued FIFO; latency for the slowest few
 * widgets goes up by a couple hundred ms but they all succeed instead of
 * 502-ing.
 */
const GA4_MAX_CONCURRENT = 4;
let ga4InFlight = 0;
const ga4Queue: Array<() => void> = [];

async function withGA4Slot<T>(fn: () => Promise<T>): Promise<T> {
  if (ga4InFlight >= GA4_MAX_CONCURRENT) {
    await new Promise<void>((resolve) => ga4Queue.push(resolve));
  }
  ga4InFlight++;
  try {
    return await fn();
  } finally {
    ga4InFlight--;
    const next = ga4Queue.shift();
    if (next) next();
  }
}

/**
 * Ensures the authenticated user has access to the :id client.
 * Mounted right after requireAuth so every analytics handler is gated.
 */
function requireClientAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const id = parseInt((req.params as { id?: string }).id ?? "", 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid client ID" });
    return;
  }
  if (!userCanAccessClient(req as AuthenticatedRequest, id)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  next();
}

router.use(requireAuth, requireClientAccess);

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

interface NotTrackedPayload {
  notTracked: true;
  platform: string;
}

function notTracked(platform: string): NotTrackedPayload {
  return { notTracked: true, platform };
}

// Sentinel rejection reason used in /summary so we can tell "this platform
// is intentionally not tracked for this client" apart from a real fetch
// failure when we build the summary payload below.
const NOT_TRACKED_REASON = "__not_tracked__";

function isNotTrackedReason(reason: unknown): boolean {
  if (reason instanceof Error) return reason.message === NOT_TRACKED_REASON;
  return String(reason).includes(NOT_TRACKED_REASON);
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
  _userId: string,
): Promise<{ auth: OAuth2Client } | { authError: PlatformErrorPayload }> {
  try {
    // Always use the workspace owner's Google credentials. External users
    // (managers, client_users) never connect their own Google account.
    const auth = await getWorkspaceOAuth2Client();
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

function resolveGa4Settings(
  credentials: {
    allowedCountries?: unknown;
    selfReferralDomains?: unknown;
    conversionEventMap?: unknown;
  } | null,
): GA4Settings {
  if (!credentials) return {};
  const ac = credentials.allowedCountries;
  const sr = credentials.selfReferralDomains;
  const cm = credentials.conversionEventMap;
  return {
    allowedCountries: Array.isArray(ac) ? (ac as string[]) : [],
    selfReferralDomains: Array.isArray(sr) ? (sr as string[]) : [],
    conversionEventMap:
      cm && typeof cm === "object" && !Array.isArray(cm)
        ? (cm as Record<string, ConversionCategory>)
        : {},
  };
}

/**
 * Short stable hash of the per-client GA4 settings so cached payloads are
 * scoped to the settings that produced them. When a user updates Allowed
 * Countries / Self-referral domains / Conversion event map, the next request
 * automatically misses the cache instead of returning a stale 15-minute-old
 * payload computed under the previous filters.
 */
function settingsHash(settings: GA4Settings): string {
  const ac = [...(settings.allowedCountries ?? [])].sort().join(",");
  const sr = [...(settings.selfReferralDomains ?? [])].sort().join(",");
  const cmEntries = Object.entries(settings.conversionEventMap ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
  const raw = `c:${ac}|s:${sr}|m:${cmEntries}`;
  // Tiny non-cryptographic hash (djb2) - collision risk is negligible at
  // this scale and we just need stable cache-key segmentation.
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// ─── GET /analytics ──────────────────────────────────────────────────────────

router.get("/analytics", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

  let period;
  try { period = parsePeriodFromQuery(req.query as Record<string, string>); }
  catch (e) { res.status(400).json({ error: (e as Error).message }); return; }

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  if (!credentials?.ga4PropertyId) {
    res.status(422).json(platformError("ga4", "GA4 property ID not configured for this client."));
    return;
  }

  const settings = resolveGa4Settings(credentials);
  // Settings hash is part of the cache key so changing Allowed Countries /
  // Self-referral domains / Conversion event map invalidates cached results
  // automatically on the next request.
  const key = cacheKey("analytics", clientId, period.startDate, period.endDate, settingsHash(settings));
  if (!shouldRefresh(req.query as Record<string, string>)) {
    const cached = analyticsCache.get(key);
    if (cached) { res.json(withCachedFlag(cached)); return; }
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  if ("authError" in authResult) { res.status(502).json(authResult.authError); return; }

  try {
    const data = await withGA4Slot(() =>
      fetchGA4Data(authResult.auth, credentials.ga4PropertyId!, period, settings),
    );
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

  if (credentials && credentials.trackGoogleAds === false) {
    res.json(notTracked("google-ads"));
    return;
  }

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
    req.log.error({ err, clientId, customerId: credentials.googleAdsCustomerId }, "google-ads fetch failed");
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

  if (credentials && credentials.trackMetaAds === false) {
    res.json(notTracked("meta-ads"));
    return;
  }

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

  const { client, credentials } = await getClientWithCreds(clientId);
  if (!client) { res.status(404).json({ error: "Client not found" }); return; }

  const settings = resolveGa4Settings(credentials);
  // Settings hash segments the cache so settings changes invalidate immediately.
  const key = cacheKey("summary", clientId, period.startDate, period.endDate, settingsHash(settings));
  if (!shouldRefresh(req.query as Record<string, string>)) {
    const cached = analyticsCache.get(key);
    if (cached) { res.json(withCachedFlag(cached)); return; }
  }

  const userId = (req as AuthenticatedRequest).userId;
  const authResult = await tryGetAuth(userId);
  const googleOAuthError: PlatformErrorPayload | null =
    "authError" in authResult ? authResult.authError : null;
  const auth = "auth" in authResult ? authResult.auth : null;

  const ga4Promise: Promise<GA4Data> = googleOAuthError
    ? Promise.reject(new Error(googleOAuthError.message))
    : !credentials?.ga4PropertyId
      ? Promise.reject(new Error("GA4 property ID not configured"))
      : fetchGA4Data(auth!, credentials.ga4PropertyId, period, settings);

  const googleAdsTracked = credentials?.trackGoogleAds !== false;
  const googleAdsPromise: Promise<GoogleAdsData> = !googleAdsTracked
    ? Promise.reject(new Error(NOT_TRACKED_REASON))
    : googleOAuthError
      ? Promise.reject(new Error(googleOAuthError.message))
      : !credentials?.googleAdsCustomerId
        ? Promise.reject(new Error("Google Ads customer ID not configured"))
        : fetchGoogleAdsData(auth!, credentials.googleAdsCustomerId, period);

  const metaAdsTracked = credentials?.trackMetaAds !== false;
  const metaToken = resolveMetaToken(credentials);
  const metaAdsPromise: Promise<MetaAdsData> = !metaAdsTracked
    ? Promise.reject(new Error(NOT_TRACKED_REASON))
    : !metaToken || !credentials?.metaAdsAccountId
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

  // Summary metrics - use phoneCalls + webformConversions from GA4 when available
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
    googleAds: googleAds ?? (
      isNotTrackedReason((googleAdsResult as PromiseRejectedResult).reason)
        ? notTracked("google-ads")
        : platformError("google-ads", (googleAdsResult as PromiseRejectedResult).reason)
    ),
    metaAds: metaAds ?? (
      isNotTrackedReason((metaAdsResult as PromiseRejectedResult).reason)
        ? notTracked("meta-ads")
        : platformError("meta-ads", (metaAdsResult as PromiseRejectedResult).reason)
    ),
    webforms: sheets ?? platformError("sheets", (sheetsResult as PromiseRejectedResult).reason),
  };

  analyticsCache.set(key, summary);
  res.json(summary);
});

// ─── GET /ga4-events ──────────────────────────────────────────────────────────
// Returns the list of distinct GA4 conversion (key) event names reported in the
// last 90 days for this client. Used to populate the per-client event mapping UI.

router.get("/ga4-events", requireAuth, async (req, res): Promise<void> => {
  const clientId = parseClientId(req.params.id as string);
  if (!clientId) { res.status(400).json({ error: "Invalid client ID" }); return; }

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
    const events = await fetchGA4ConversionEventNames(authResult.auth, credentials.ga4PropertyId);
    res.json({ events });
  } catch (err) {
    res.status(502).json(platformError("ga4", err));
  }
});

// ─── Raw Data Endpoints ───────────────────────────────────────────────────────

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
    const rows = await fetchGA4TrafficRaw(authResult.auth, credentials.ga4PropertyId, period, resolveGa4Settings(credentials));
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
    const rows = await fetchGA4EventsRaw(authResult.auth, credentials.ga4PropertyId, period, resolveGa4Settings(credentials));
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
