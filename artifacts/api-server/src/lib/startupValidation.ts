/**
 * Startup validation - fail fast with clear error messages if required
 * environment variables are missing. Called once before the server starts.
 */

interface SecretSpec {
  key: string;
  description: string;
}

const REQUIRED_AT_STARTUP: SecretSpec[] = [
  { key: "DATABASE_URL", description: "Postgres connection string" },
  { key: "CLERK_SECRET_KEY", description: "Clerk server secret key (auto-provisioned)" },
  { key: "SESSION_SECRET", description: "Used to sign OAuth state nonces" },
  { key: "TOKEN_ENCRYPTION_KEY", description: "64-char hex key for AES-256-GCM token encryption" },
];

const REQUIRED_FOR_GOOGLE_OAUTH: SecretSpec[] = [
  { key: "GOOGLE_CLIENT_ID", description: "Google Cloud OAuth 2.0 Client ID" },
  { key: "GOOGLE_CLIENT_SECRET", description: "Google Cloud OAuth 2.0 Client Secret" },
];

// Optional but required for Google Ads API access
const REQUIRED_FOR_GOOGLE_ADS: SecretSpec[] = [
  {
    key: "GOOGLE_ADS_DEVELOPER_TOKEN",
    description:
      "Google Ads API developer token. Request at: " +
      "https://developers.google.com/google-ads/api/docs/get-started/dev-token",
  },
];

export function validateStartupSecrets(): void {
  const missing: string[] = [];

  for (const { key, description } of REQUIRED_AT_STARTUP) {
    if (!process.env[key]) {
      missing.push(`  - ${key}: ${description}`);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables:\n${missing.join("\n")}\n\n` +
        "Add these to Replit Secrets before starting the server.",
    );
  }

  // Warn (not throw) for Google OAuth - app can still start, just OAuth won't work
  const missingGoogle = REQUIRED_FOR_GOOGLE_OAUTH.filter(({ key }) => !process.env[key]);
  if (missingGoogle.length > 0) {
    console.warn(
      "[startup] WARNING: Google OAuth will not work - missing secrets:\n" +
        missingGoogle.map(({ key, description }) => `  - ${key}: ${description}`).join("\n"),
    );
  }

  // Warn for Google Ads developer token - app starts fine, Ads endpoint returns 502
  const missingAds = REQUIRED_FOR_GOOGLE_ADS.filter(({ key }) => !process.env[key]);
  if (missingAds.length > 0) {
    console.warn(
      "[startup] WARNING: Google Ads API will not work - missing secrets:\n" +
        missingAds.map(({ key, description }) => `  - ${key}: ${description}`).join("\n"),
    );
  }

  // Validate TOKEN_ENCRYPTION_KEY is exactly 64 hex chars (32 bytes)
  const encKey = process.env.TOKEN_ENCRYPTION_KEY;
  if (encKey && encKey.length !== 64) {
    throw new Error(
      `TOKEN_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes). ` +
        `Got ${encKey.length} characters. ` +
        `Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
    );
  }
}
