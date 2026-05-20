// External Clerk migration: when EXTERNAL_CLERK_* secrets are set, map them
// onto the env vars Clerk's SDK reads by default. This MUST happen before any
// module that touches process.env.CLERK_* is evaluated. Under ESM the static
// `import` statements at the top of a module are hoisted and run before the
// body, so we use a dynamic import here to guarantee remap-then-load order.
if (process.env.EXTERNAL_CLERK_SECRET_KEY) {
  process.env.CLERK_SECRET_KEY = process.env.EXTERNAL_CLERK_SECRET_KEY;
  // External Clerk talks directly to clerk.com — wipe the Replit proxy
  // settings the SDK would otherwise auto-read, or it builds OAuth/session
  // handshake redirects to `/api/__clerk/...` which we no longer serve.
  delete process.env.CLERK_PROXY_URL;
  delete process.env.CLERK_DOMAIN;
}
if (process.env.EXTERNAL_CLERK_PUBLISHABLE_KEY) {
  process.env.CLERK_PUBLISHABLE_KEY = process.env.EXTERNAL_CLERK_PUBLISHABLE_KEY;
}

// Fail fast if external-Clerk config is half-applied: a publishable key
// without a matching secret (or vice versa) silently produces a split-brain
// auth setup where the frontend points at one tenant and the backend at
// another.
const extPub = process.env.EXTERNAL_CLERK_PUBLISHABLE_KEY;
const extSec = process.env.EXTERNAL_CLERK_SECRET_KEY;
if (Boolean(extPub) !== Boolean(extSec)) {
  throw new Error(
    "EXTERNAL_CLERK_PUBLISHABLE_KEY and EXTERNAL_CLERK_SECRET_KEY must be " +
      "set together. Either provide both (to use your own Clerk tenant) or " +
      "neither (to use Replit-managed Clerk).",
  );
}

const { default: app } = await import("./app");
const { logger } = await import("./lib/logger");
const { validateStartupSecrets } = await import("./lib/startupValidation");

validateStartupSecrets();

// One-shot user-table reset for migrations (e.g. switching Clerk tenants
// strands the production users table with stale Clerk user IDs that no
// longer match the new tenant, blocking owner auto-bootstrap).
// Set RESET_USERS_ON_BOOT=true in deployment secrets, redeploy, sign in to
// become the new owner, then REMOVE the env var and redeploy again so it
// can't accidentally wipe users on future boots.
if (process.env.RESET_USERS_ON_BOOT === "true") {
  const { db, usersTable } = await import("@workspace/db");
  const { sql } = await import("drizzle-orm");
  await db.execute(sql`TRUNCATE TABLE ${usersTable} CASCADE`);
  logger.warn(
    "[startup] RESET_USERS_ON_BOOT=true → truncated users table. " +
      "REMOVE this env var now to prevent future boots from wiping users.",
  );
}

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
