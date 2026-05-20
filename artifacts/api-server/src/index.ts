// External Clerk migration: when EXTERNAL_CLERK_* secrets are set, map them
// onto the env vars Clerk's SDK reads by default. This MUST happen before any
// module that touches process.env.CLERK_* is evaluated. Under ESM the static
// `import` statements at the top of a module are hoisted and run before the
// body, so we use a dynamic import here to guarantee remap-then-load order.
if (process.env.EXTERNAL_CLERK_SECRET_KEY) {
  process.env.CLERK_SECRET_KEY = process.env.EXTERNAL_CLERK_SECRET_KEY;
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
