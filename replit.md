# Unified Client Analytics Dashboard

A multi-client analytics hub that pulls live data from Google Analytics 4, Google Ads, Meta Ads, and Google Sheets - all in one place, filtered by week or month.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` - run the API server (port 8080)
- `pnpm run typecheck` - full typecheck across all packages
- `pnpm run build` - typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` - regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` - push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run seed` - seed JCH Builders as the first client

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 + Clerk Auth (`@clerk/express`)
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild
- Google APIs: `googleapis` + `google-auth-library` (GA4, Sheets, Ads REST)
- Meta Ads: direct fetch to Graph API v19.0 (no SDK, System User token per client)

## Where things live

- DB schema: `lib/db/src/schema/clients.ts` - clients, client_credentials, google_tokens, users tables
- API spec: `lib/api-spec/openapi.yaml` - source of truth for all API contracts
- Generated hooks: `lib/api-client-react/src/generated/`
- Auth middleware: `artifacts/api-server/src/middlewares/requireAuth.ts`
- Client routes: `artifacts/api-server/src/routes/clients.ts`
- Google OAuth routes: `artifacts/api-server/src/routes/auth.ts`
- **Analytics routes**: `artifacts/api-server/src/routes/analytics.ts` - all 5 data endpoints
- **Platform integrations**: `artifacts/api-server/src/integrations/` - ga4.ts, googleAds.ts, metaAds.ts, sheets.ts
- **Cache**: `artifacts/api-server/src/lib/cache.ts` - 15-min in-memory TTL cache
- **Date utilities**: `artifacts/api-server/src/lib/dateRange.ts` - weekly (Mon-Sun) + monthly period parsing
- Token encryption: `artifacts/api-server/src/lib/tokenEncryption.ts` (AES-256-GCM)
- OAuth state signing: `artifacts/api-server/src/lib/oauthState.ts` (HMAC-SHA256)
- Seed script: `artifacts/api-server/src/seed.ts`

## API Endpoints

### Analytics (all require Clerk auth)

| Endpoint | Description |
|---|---|
| `GET /api/clients/:id/analytics` | GA4 sessions, active users, conversions, conversion rate |
| `GET /api/clients/:id/google-ads` | Google Ads clicks, impressions, spend, CPC, CPM, CTR |
| `GET /api/clients/:id/meta-ads` | Meta Ads reach, impressions, spend, CPC, CPM, CTR |
| `GET /api/clients/:id/webforms` | Google Sheets webform submissions |
| `GET /api/clients/:id/summary` | Aggregated: traffic, conversions, conversion rate, total spend, CPL |

### Query parameters (all analytics endpoints)

- `?period=weekly&date=2025-05-05` - Mon-Sun week containing the date (default: current week)
- `?period=monthly&month=2025-05` - full calendar month
- `?refresh=true` - bypass 15-min in-memory cache

### Error format for platform failures

```json
{ "error": true, "platform": "ga4", "message": "..." }
```

One failing platform never crashes the whole summary - each error is returned inline.

## Architecture decisions

- Google OAuth tokens stored per-user (Clerk user ID) in `google_tokens` table, encrypted at rest (AES-256-GCM)
- OAuth `state` param is HMAC-SHA256 signed with 10-min TTL - prevents account-linking attacks
- Client credentials (GA4 ID, Ads customer ID, Sheet ID, Meta token) stored per-client in `client_credentials`
- Meta Ads uses a long-lived System User token stored per client (not OAuth) - Meta's token lifecycle differs from Google's
- Google Ads uses REST API directly (`https://googleads.googleapis.com/v17`) with GAQL queries
- Summary endpoint (`/summary`) calls all 4 sources in parallel via `Promise.allSettled` - individual failures don't block others
- 15-minute in-memory TTL cache keyed by `clientId:platform:startDate:endDate` - supports `?refresh=true` cache bust
- CORS is an explicit allowlist (Replit dev + .replit.app subdomains) - never reflects arbitrary origins with `credentials: true`
- Clerk proxy middleware (`/api/__clerk`) enables OAuth callbacks on custom domains without DNS CNAME setup

## Required Secrets

All of these must be set for the app to work correctly:

| Secret | Source | Required? |
|---|---|---|
| `DATABASE_URL` | Auto-provisioned | Yes |
| `CLERK_SECRET_KEY` | Auto-provisioned by Clerk | Yes |
| `CLERK_PUBLISHABLE_KEY` | Auto-provisioned by Clerk | Yes |
| `SESSION_SECRET` | Auto-provisioned | Yes |
| `TOKEN_ENCRYPTION_KEY` | Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | Yes |
| `GOOGLE_CLIENT_ID` | Google Cloud Console → OAuth 2.0 | Yes (for Google integrations) |
| `GOOGLE_CLIENT_SECRET` | Google Cloud Console → OAuth 2.0 | Yes (for Google integrations) |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | https://developers.google.com/google-ads/api/docs/get-started/dev-token | Yes (for Google Ads) |
| `GOOGLE_ADS_MANAGER_CUSTOMER_ID` | Optional. Only needed if OAuth account is a Manager (MCC) account | No |

## Startup validation

The server throws at startup if `DATABASE_URL`, `SESSION_SECRET`, or `TOKEN_ENCRYPTION_KEY` are missing. It warns (not throws) if `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, or `GOOGLE_ADS_DEVELOPER_TOKEN` are missing - the app starts, but those integrations return structured errors.

## Gotchas

- Run `pnpm --filter @workspace/api-spec run codegen` after any OpenAPI spec change before building the frontend
- Google OAuth redirect URI must be registered in Google Cloud Console: `https://[domain]/api/auth/google/callback`
- Enable these APIs in Google Cloud Console: Google Analytics Data API, Google Ads API, Google Sheets API v4
- `ga4PropertyId` in `client_credentials` is the **numeric** property ID (e.g. "123456789"), NOT the measurement ID (G-XXXXXXX). Find it in GA4 Admin → Property Settings.
- Google Ads customer ID in `client_credentials` is the 10-digit ID (dashes optional - stripped automatically)
- Meta Ads uses per-client access tokens (`client_credentials.meta_access_token`), not a global OAuth flow
- `APP_URL` env var must match the app's public domain for OAuth redirects and CORS to work correctly
- Seed script is idempotent - safe to run multiple times
- CORS allowlist covers `*.sisko.replit.dev` and `*.replit.app` - if deploying to a custom domain, add it via `FRONTEND_URL` env var

## Meta App Setup (for Meta Ads)

1. Go to https://developers.facebook.com → create a Business App
2. Add the "Marketing API" product
3. In Meta Business Suite → Settings → Users → System Users: https://business.facebook.com/settings/system-users
4. Create a System User with Admin or Analyst access to the Ad Account
5. Generate a token with permissions: `ads_read`, `read_insights`
6. System User tokens are long-lived (don't expire) - no refresh needed
7. Store it via PUT /api/clients/:id: `{ "credentials": { "metaAccessToken": "<token>", "metaAdsAccountId": "act_<id>" } }`

## JCH Builders (first client, seeded)

- GA4 Measurement ID: G-K5Y6DQYYTC
- GA4 Property ID: (set via PUT /api/clients/1 credentials.ga4PropertyId - the numeric ID from GA4 Admin)
- GTM: GTM-NP7SF3R5
- Sheet ID: 1BhKn_YDuc94NsATLEv64vBjaRnXikJ-xuLQm5vezxd4
- Meta Pixel: 1757655935209293

## User preferences

- Weekly period = Monday to Sunday
- Dashboard shows both Google Ads and Meta Ads sections separately
- One failing platform should never break the whole dashboard
