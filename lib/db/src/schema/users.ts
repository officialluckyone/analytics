import { pgTable, text, timestamp, integer, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { clientsTable } from "./clients";

/**
 * Roles:
 *  - "owner": full access (existing Google-authenticated team members)
 *  - "manager": external user, can view only assigned clients (no settings)
 *  - "client_user": external user, locked to a single assigned client
 */
export const USER_ROLES = ["owner", "manager", "client_user"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * Tracks authenticated users (synced from Clerk).
 * id is the Clerk user ID (e.g. "user_xxxxx").
 * Created on first login via upsert; role defaults to "owner" for
 * Google-authenticated team members and is explicitly set to
 * "manager"/"client_user" when the owner creates an external user via the
 * Team page.
 */
export const usersTable = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  username: text("username"),
  role: text("role").$type<UserRole>().notNull().default("owner"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Join table mapping a user to the clients they can access.
 * Owners are not stored here (they have access to every client implicitly).
 * Managers may have many rows; client_users have exactly one row.
 */
export const userClientsTable = pgTable(
  "user_clients",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    clientId: integer("client_id")
      .notNull()
      .references(() => clientsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.clientId] })],
);

export const insertUserSchema = createInsertSchema(usersTable).omit({
  createdAt: true,
  updatedAt: true,
});

export type User = typeof usersTable.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type UserClient = typeof userClientsTable.$inferSelect;
