/**
 * Seed script — inserts JCH Builders as the first client with known credentials.
 * Run: pnpm --filter @workspace/api-server run seed
 *
 * META APP SETUP INSTRUCTIONS:
 * -----------------------------
 * To connect Meta / Facebook Ads, you need a Meta Business App with a long-lived System User token.
 *
 * Steps:
 * 1. Go to https://developers.facebook.com and create a new App (Business type).
 * 2. Add the "Marketing API" product to your app.
 * 3. In your Meta Business Suite (business.facebook.com), go to Settings > Users > System Users.
 * 4. Create a System User and assign it Admin access to your Ad Account.
 * 5. Generate a token for the System User with these permissions:
 *    - ads_read
 *    - ads_management
 *    - pages_read_engagement
 *    - business_management
 * 6. Select "Never" as the token expiry (long-lived system user token).
 * 7. Store:
 *    - META_APP_ID: Your App ID from the Meta App Dashboard
 *    - META_APP_SECRET: Your App Secret from the Meta App Dashboard
 *    - The access token goes into client_credentials.meta_access_token per client in the DB
 *
 * GOOGLE OAUTH SETUP INSTRUCTIONS:
 * ---------------------------------
 * 1. Go to https://console.cloud.google.com
 * 2. Create a new project (or use existing).
 * 3. Enable these APIs: Google Analytics Data API, Google Ads API, Google Sheets API.
 * 4. Go to APIs & Services > Credentials > Create OAuth 2.0 Client ID.
 * 5. Application type: Web application.
 * 6. Add Authorized redirect URIs: https://YOUR_DOMAIN/api/auth/google/callback
 * 7. Store GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET as secrets.
 * 8. Set APP_URL env var to your app's base URL (e.g. https://yourapp.replit.app).
 */

import { db } from "@workspace/db";
import { clientsTable, clientCredentialsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const JCH_BUILDERS = {
  name: "JCH Builders",
  domain: "jchbuilders.com.au",
  gtmId: "GTM-NP7SF3R5",
  metaPixelId: "1757655935209293",
};

const JCH_CREDENTIALS = {
  ga4MeasurementId: "G-K5Y6DQYYTC",
  ga4PropertyId: null,
  googleAdsCustomerId: null,
  googleSheetId: "1BhKn_YDuc94NsATLEv64vBjaRnXikJ-xuLQm5vezxd4",
  metaAdsAccountId: null,
  metaAccessToken: null,
};

async function seed() {
  console.log("Seeding database...");

  const existing = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.domain, JCH_BUILDERS.domain))
    .limit(1);

  if (existing.length > 0) {
    console.log("JCH Builders already exists — skipping client insert.");
    const client = existing[0];

    const existingCreds = await db
      .select()
      .from(clientCredentialsTable)
      .where(eq(clientCredentialsTable.clientId, client.id))
      .limit(1);

    if (existingCreds.length === 0) {
      await db.insert(clientCredentialsTable).values({
        clientId: client.id,
        ...JCH_CREDENTIALS,
      });
      console.log("Inserted credentials for JCH Builders.");
    } else {
      console.log("Credentials already exist for JCH Builders — skipping.");
    }

    console.log("Seeding complete.");
    process.exit(0);
  }

  const [client] = await db
    .insert(clientsTable)
    .values(JCH_BUILDERS)
    .returning();

  console.log(`Created client: ${client.name} (id=${client.id})`);

  await db.insert(clientCredentialsTable).values({
    clientId: client.id,
    ...JCH_CREDENTIALS,
  });

  console.log("Inserted credentials for JCH Builders.");
  console.log("Seeding complete.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
