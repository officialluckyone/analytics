import { Router } from "express";
import { google } from "googleapis";
import { db } from "@workspace/db";
import { googleTokensTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";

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

router.get("/google", requireAuth, (req, res) => {
  const userId = (req as AuthenticatedRequest).userId;
  const oauth2Client = getOAuth2Client();
  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
    state: userId,
  });
  res.redirect(url);
});

router.get("/google/callback", async (req, res) => {
  const { code, state: userId, error } = req.query as Record<string, string>;

  if (error) {
    return res.redirect(`${process.env.APP_URL || ""}/settings?error=google_auth_denied`);
  }

  if (!code || !userId) {
    return res.status(400).json({ error: "Missing code or state" });
  }

  try {
    const oauth2Client = getOAuth2Client();
    const { tokens } = await oauth2Client.getToken(code);

    await db
      .insert(googleTokensTable)
      .values({
        userId,
        accessToken: tokens.access_token!,
        refreshToken: tokens.refresh_token ?? null,
        expiryDate: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        scope: tokens.scope ?? null,
      })
      .onConflictDoUpdate({
        target: googleTokensTable.userId,
        set: {
          accessToken: tokens.access_token!,
          refreshToken: tokens.refresh_token ?? null,
          expiryDate: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
          scope: tokens.scope ?? null,
          updatedAt: new Date(),
        },
      });

    res.redirect(`${process.env.APP_URL || ""}/settings?google=connected`);
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    res.redirect(`${process.env.APP_URL || ""}/settings?error=google_auth_failed`);
  }
});

router.get("/google/status", requireAuth, async (req, res) => {
  const userId = (req as AuthenticatedRequest).userId;
  try {
    const [tokens] = await db
      .select({ id: googleTokensTable.id, scope: googleTokensTable.scope, updatedAt: googleTokensTable.updatedAt })
      .from(googleTokensTable)
      .where(eq(googleTokensTable.userId, userId))
      .limit(1);
    res.json({ connected: !!tokens, scope: tokens?.scope ?? null, updatedAt: tokens?.updatedAt ?? null });
  } catch (err) {
    res.status(500).json({ error: "Failed to check Google auth status" });
  }
});

router.delete("/google", requireAuth, async (req, res) => {
  const userId = (req as AuthenticatedRequest).userId;
  try {
    await db.delete(googleTokensTable).where(eq(googleTokensTable.userId, userId));
    res.json({ disconnected: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to disconnect Google account" });
  }
});

export default router;
