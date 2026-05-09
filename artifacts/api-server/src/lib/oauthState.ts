/**
 * HMAC-signed OAuth state nonce.
 * Prevents OAuth state parameter tampering / account-linking attacks.
 *
 * The state payload is: userId|timestamp|random — HMAC-SHA256 signed with SESSION_SECRET.
 * The callback verifies the signature, checks expiry (10 min TTL), and returns the userId.
 */

import crypto from "crypto";

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET must be set");
  return secret;
}

/**
 * Creates a signed state string embedding the userId.
 */
export function createOAuthState(userId: string): string {
  const ts = Date.now().toString();
  const nonce = crypto.randomBytes(16).toString("hex");
  const payload = `${userId}|${ts}|${nonce}`;
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("hex");
  return Buffer.from(`${payload}|${sig}`).toString("base64url");
}

/**
 * Verifies a signed state string and returns the embedded userId.
 * Throws if invalid, tampered, or expired.
 */
export function verifyOAuthState(state: string): string {
  let decoded: string;
  try {
    decoded = Buffer.from(state, "base64url").toString("utf8");
  } catch {
    throw new Error("Invalid state encoding");
  }

  const parts = decoded.split("|");
  if (parts.length !== 4) throw new Error("Invalid state format");

  const [userId, ts, nonce, sig] = parts;
  const payload = `${userId}|${ts}|${nonce}`;
  const expectedSig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("hex");

  // Constant-time comparison to prevent timing attacks
  if (!crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expectedSig, "hex"))) {
    throw new Error("Invalid state signature");
  }

  const age = Date.now() - parseInt(ts, 10);
  if (age > STATE_TTL_MS || age < 0) {
    throw new Error("State expired or from the future");
  }

  return userId;
}
