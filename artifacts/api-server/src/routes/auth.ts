import { Router } from "express";
import { google } from "googleapis";
import { db } from "@workspace/db";
import { googleTokensTable, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireOwner } from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";
import { createOAuthState, verifyOAuthState } from "../lib/oauthState";
import { encryptToken, decryptToken } from "../lib/tokenEncryption";

const router = Router();

function getOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI ||
      `${process.env.APP_URL || ""}/api/auth/google/callback`,
  );
}

const SCOPES = [
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/adwords",
  "https://www.googleapis.com/auth/spreadsheets.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
];

// Initiate Google OAuth — requires authenticated Clerk session.
// State is a signed HMAC nonce embedding the userId to prevent account-linking attacks.
// Supports two response modes:
//   - Accept: application/json  → returns { url } (for fetch-then-redirect flows)
//   - Otherwise                 → 302 redirect to Google (for direct browser navigation)
router.get("/google", requireAuth, requireOwner, (req, res) => {
  const userId = (req as AuthenticatedRequest).userId;
  const oauth2Client = getOAuth2Client();
  const state = createOAuthState(userId);
  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
    state,
  });
  if (req.headers.accept?.includes("application/json")) {
    res.json({ url });
  } else {
    res.redirect(url);
  }
});

// Google OAuth callback — verifies signed state before trusting the userId.
// Tokens are encrypted (AES-256-GCM) before storage.
router.get("/google/callback", async (req, res): Promise<void> => {
  const { code, state, error } = req.query as Record<string, string>;
  const appUrl = process.env.APP_URL || "";

  if (error) {
    res.redirect(`${appUrl}/settings?error=google_auth_denied`);
    return;
  }

  if (!code || !state) {
    res.status(400).json({ error: "Missing code or state" });
    return;
  }

  let userId: string;
  try {
    userId = verifyOAuthState(state);
  } catch (e) {
    // Invalid / expired / tampered state — reject
    res.redirect(`${appUrl}/settings?error=google_auth_invalid_state`);
    return;
  }

  try {
    const oauth2Client = getOAuth2Client();
    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.access_token) {
      res.redirect(`${appUrl}/settings?error=google_auth_no_token`);
      return;
    }

    await db
      .insert(googleTokensTable)
      .values({
        userId,
        accessToken: encryptToken(tokens.access_token),
        refreshToken: tokens.refresh_token
          ? encryptToken(tokens.refresh_token)
          : null,
        expiryDate: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        scope: tokens.scope ?? null,
      })
      .onConflictDoUpdate({
        target: googleTokensTable.userId,
        set: {
          accessToken: encryptToken(tokens.access_token),
          refreshToken: tokens.refresh_token
            ? encryptToken(tokens.refresh_token)
            : null,
          expiryDate: tokens.expiry_date
            ? new Date(tokens.expiry_date)
            : null,
          scope: tokens.scope ?? null,
          updatedAt: new Date(),
        },
      });

    res.redirect(`${appUrl}/settings?google=connected`);
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    res.redirect(`${appUrl}/settings?error=google_auth_failed`);
  }
});

router.get("/google/status", requireAuth, requireOwner, async (req, res) => {
  // If a shared refresh token is configured server-side, report as connected
  if (process.env.GOOGLE_REFRESH_TOKEN) {
    res.json({
      connected: true,
      scope: "analytics.readonly spreadsheets.readonly adwords userinfo.email",
      updatedAt: null,
      via: "server_refresh_token",
    });
    return;
  }

  const userId = (req as AuthenticatedRequest).userId;
  try {
    const [tokens] = await db
      .select({
        id: googleTokensTable.id,
        scope: googleTokensTable.scope,
        updatedAt: googleTokensTable.updatedAt,
      })
      .from(googleTokensTable)
      .where(eq(googleTokensTable.userId, userId))
      .limit(1);
    res.json({
      connected: !!tokens,
      scope: tokens?.scope ?? null,
      updatedAt: tokens?.updatedAt ?? null,
    });
  } catch (_err) {
    res.status(500).json({ error: "Failed to check Google auth status" });
  }
});

router.delete("/google", requireAuth, requireOwner, async (req, res) => {
  const userId = (req as AuthenticatedRequest).userId;
  try {
    await db
      .delete(googleTokensTable)
      .where(eq(googleTokensTable.userId, userId));
    res.json({ disconnected: true });
  } catch (_err) {
    res.status(500).json({ error: "Failed to disconnect Google account" });
  }
});

/**
 * Returns a configured OAuth2 client for Google API calls.
 *
 * Priority:
 *   1. GOOGLE_REFRESH_TOKEN env secret — shared server credential, no OAuth
 *      redirect flow required. Used when the secret is present (recommended
 *      approach when service-account keys are blocked by org policy).
 *   2. Per-user DB tokens — stored after a user completes the OAuth redirect
 *      flow via /api/auth/google. Legacy / fallback path.
 */
export async function getAuthenticatedOAuth2Client(userId: string) {
  const sharedRefreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (sharedRefreshToken) {
    const oauth2Client = getOAuth2Client();
    oauth2Client.setCredentials({ refresh_token: sharedRefreshToken });
    return oauth2Client;
  }

  // Fall back to per-user tokens stored after OAuth redirect flow
  const [tokenRow] = await db
    .select()
    .from(googleTokensTable)
    .where(eq(googleTokensTable.userId, userId))
    .limit(1);
  return buildClientFromTokenRow(userId, tokenRow);
}

/**
 * Returns a Google OAuth2 client using the workspace owner's stored token.
 * This is the credential used for all client-data fetches (GA4, Ads,
 * Sheets) regardless of which role is making the API request — managers
 * and client_users can never connect their own Google account, so all
 * analytics traffic is signed by the owner's single shared Google identity.
 */
export async function getWorkspaceOAuth2Client() {
  const sharedRefreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (sharedRefreshToken) {
    const oauth2Client = getOAuth2Client();
    oauth2Client.setCredentials({ refresh_token: sharedRefreshToken });
    return oauth2Client;
  }

  const [owner] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.role, "owner"))
    .limit(1);

  if (!owner) {
    throw new Error(
      "No workspace owner is configured. The owner must sign in first.",
    );
  }

  const [tokenRow] = await db
    .select()
    .from(googleTokensTable)
    .where(eq(googleTokensTable.userId, owner.id))
    .limit(1);
  return buildClientFromTokenRow(owner.id, tokenRow);
}

function buildClientFromTokenRow(
  userId: string,
  tokenRow: typeof googleTokensTable.$inferSelect | undefined,
) {

  if (!tokenRow) {
    throw new Error(
      "Google account not connected. Add a GOOGLE_REFRESH_TOKEN secret or connect your Google account in Settings.",
    );
  }

  const oauth2Client = getOAuth2Client();
  oauth2Client.setCredentials({
    access_token: decryptToken(tokenRow.accessToken),
    refresh_token: tokenRow.refreshToken
      ? decryptToken(tokenRow.refreshToken)
      : undefined,
    expiry_date: tokenRow.expiryDate?.getTime() ?? undefined,
  });

  // Refresh and persist updated tokens if expired
  oauth2Client.on("tokens", async (freshTokens) => {
    if (freshTokens.access_token) {
      await db
        .update(googleTokensTable)
        .set({
          accessToken: encryptToken(freshTokens.access_token),
          ...(freshTokens.refresh_token && {
            refreshToken: encryptToken(freshTokens.refresh_token),
          }),
          expiryDate: freshTokens.expiry_date
            ? new Date(freshTokens.expiry_date)
            : null,
          updatedAt: new Date(),
        })
        .where(eq(googleTokensTable.userId, userId));
    }
  });

  return oauth2Client;
}

export default router;
