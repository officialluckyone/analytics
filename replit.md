# Unified Client Analytics Dashboard

A multi-client analytics hub that pulls live data from Google Analytics 4, Google Ads, Meta Ads, and Google Sheets — all in one place, filtered by week or month.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run seed` — seed JCH Builders as the first client

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 + Clerk Auth (`@clerk/express`)
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild
- Google APIs: `googleapis` + `google-auth-library`

## Where things live

- DB schema: `lib/db/src/schema/clients.ts` — clients, client_credentials, google_tokens tables
- API spec: `lib/api-spec/openapi.yaml` — source of truth for all API contracts
- Generated hooks: `lib/api-client-react/src/generated/`
- Auth middleware: `artifacts/api-server/src/middlewares/requireAuth.ts`
- Client routes: `artifacts/api-server/src/routes/clients.ts`
- Google OAuth routes: `artifacts/api-server/src/routes/auth.ts`
- Seed script: `artifacts/api-server/src/seed.ts`

## Architecture decisions

- Google OAuth tokens stored per-user (Clerk user ID) in `google_tokens` table — one set of tokens covers GA4, Google Ads, and Sheets for the whole team
- Client credentials (GA4 ID, Ads customer ID, Sheet ID, Meta token) stored per-client in `client_credentials` — separate from the main `clients` table for cleaner separation
- Meta Ads uses a long-lived System User token stored per client (not OAuth) — Meta's token lifecycle is managed differently from Google's
- Clerk proxy middleware (`/api/__clerk`) enables OAuth callbacks on custom domains without DNS CNAME setup
- All protected routes use `requireAuth` middleware which reads the Clerk session from the request

## Product

Multi-client analytics dashboard for a marketing agency. Team members log in once, connect their Google account via OAuth, and can view traffic, conversions, ad spend, and webform leads for any client — filtered by week (Mon–Sun) or month.

## Required Secrets

- `DATABASE_URL` — Postgres connection string (auto-provisioned)
- `CLERK_SECRET_KEY` — Auto-provisioned by Clerk setup
- `CLERK_PUBLISHABLE_KEY` — Auto-provisioned by Clerk setup
- `GOOGLE_CLIENT_ID` — From Google Cloud Console OAuth 2.0 credentials
- `GOOGLE_CLIENT_SECRET` — From Google Cloud Console OAuth 2.0 credentials
- `META_APP_ID` — From Meta Business App (for Meta Ads integration)
- `META_APP_SECRET` — From Meta Business App

## Gotchas

- Run `pnpm --filter @workspace/api-spec run codegen` after any OpenAPI spec change before building the frontend
- Google OAuth redirect URI must be registered in Google Cloud Console: `https://[domain]/api/auth/google/callback`
- Enable these APIs in Google Cloud: Google Analytics Data API, Google Ads API, Google Sheets API
- Meta Ads uses per-client access tokens (stored in `client_credentials.meta_access_token`), not a global OAuth flow
- `APP_URL` env var must match the app's public domain for OAuth redirects to work correctly
- Seed script is idempotent — safe to run multiple times

## Meta App Setup (for Meta Ads)

1. Go to https://developers.facebook.com → create a Business App
2. Add the "Marketing API" product
3. In Meta Business Suite → Settings → Users → System Users
4. Create a System User with Admin access to the Ad Account
5. Generate a token with: `ads_read`, `ads_management`, `pages_read_engagement`, `business_management`
6. Set token expiry to "Never" (long-lived system user token)
7. Store the token in `client_credentials.meta_access_token` for each client

## User preferences

- Weekly period = Monday to Sunday
- Dashboard shows both Google Ads and Meta Ads sections separately
- One failing platform should never break the whole dashboard
