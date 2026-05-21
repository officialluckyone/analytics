import { pgTable, text, serial, timestamp, integer, jsonb, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const clientsTable = pgTable("clients", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  domain: text("domain").notNull(),
  gtmId: text("gtm_id"),
  metaPixelId: text("meta_pixel_id"),
  logoUrl: text("logo_url"),
  currency: text("currency").notNull().default("AUD"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const clientCredentialsTable = pgTable("client_credentials", {
  id: serial("id").primaryKey(),
  clientId: integer("client_id")
    .notNull()
    .references(() => clientsTable.id, { onDelete: "cascade" }),
  ga4MeasurementId: text("ga4_measurement_id"),
  ga4PropertyId: text("ga4_property_id"),
  googleAdsCustomerId: text("google_ads_customer_id"),
  googleSheetId: text("google_sheet_id"),
  metaAdsAccountId: text("meta_ads_account_id"),
  metaAccessToken: text("meta_access_token"),
  trackGoogleAds: boolean("track_google_ads").notNull().default(true),
  trackMetaAds: boolean("track_meta_ads").notNull().default(true),
  allowedCountries: jsonb("allowed_countries").$type<string[]>().notNull().default([]),
  selfReferralDomains: jsonb("self_referral_domains").$type<string[]>().notNull().default([]),
  conversionEventMap: jsonb("conversion_event_map").$type<Record<string, "webform" | "phone" | "ignore">>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const googleTokensTable = pgTable("google_tokens", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull().unique(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
  expiryDate: timestamp("expiry_date"),
  scope: text("scope"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertClientSchema = createInsertSchema(clientsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectClientSchema = createSelectSchema(clientsTable);

export const insertClientCredentialsSchema = createInsertSchema(
  clientCredentialsTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export const insertGoogleTokensSchema = createInsertSchema(
  googleTokensTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type InsertClient = z.infer<typeof insertClientSchema>;
export type Client = typeof clientsTable.$inferSelect;
export type ClientCredentials = typeof clientCredentialsTable.$inferSelect;
export type InsertClientCredentials = z.infer<
  typeof insertClientCredentialsSchema
>;
export type GoogleTokens = typeof googleTokensTable.$inferSelect;
