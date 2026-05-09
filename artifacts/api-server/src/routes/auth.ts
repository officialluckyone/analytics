import { Router } from "express";
import { google } from "googleapis";
import { db } from "@workspace/db";
import { googleTokensTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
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
router.get("/google", requireAuth, (req, res) => {
  const userId = (req as AuthenticatedRequest).userId;
  const oauth2Client = getOAuth2Client();
  const state = createOAuthState(userId);
  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
    state,
  });
  const redirectUri = process.env.GOOGLE_REDIRECT_URI ||
    `${process.env.APP_URL || ""}/api/auth/google/callback`;
  console.log(`[google-oauth] redirect_uri sent to Google: ${redirectUri}`);
  console.log(`[google-oauth] auth URL: ${url}`);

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

router.get("/google/status", requireAuth, async (req, res) => {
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

router.delete("/google", requireAuth, async (req, res) => {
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
 * Helper for Task #2: returns a configured OAuth2 client with decrypted tokens
 * for a given Clerk userId. Handles token refresh automatically.
 */
export async function getAuthenticatedOAuth2Client(userId: string) {
  const [tokenRow] = await db
    .select()
    .from(googleTokensTable)
    .where(eq(googleTokensTable.userId, userId))
    .limit(1);

  if (!tokenRow) {
    throw new Error(`No Google tokens found for user ${userId}`);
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
