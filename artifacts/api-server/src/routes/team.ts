/**
 * Team management routes - owner-only.
 *
 * Lets the owner create / edit / delete external users (managers and
 * client users), assign which clients they can see, and reset passwords.
 *
 * Each operation keeps Clerk and the local DB in sync:
 *  - Create user → clerkClient.users.createUser + insert local users row + insert user_clients
 *  - Update assignments → replace user_clients rows for that user
 *  - Reset password → clerkClient.users.updateUser({ password })
 *  - Delete (revoke) → clerkClient.users.deleteUser + cascade-delete local rows
 */
import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { usersTable, userClientsTable, clientsTable, USER_ROLES } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import {
  requireAuth,
  requireOwner,
  clerkClient,
} from "../middlewares/requireAuth";
import { logger } from "../lib/logger";

const router = Router();

router.use(requireAuth, requireOwner);

const ExternalRole = z.enum(["manager", "client_user"]);

const CreateUserBody = z.object({
  username: z.string().min(3).max(64).regex(/^[a-zA-Z0-9_.-]+$/),
  role: ExternalRole,
  clientIds: z.array(z.number().int().positive()).default([]),
});

const UpdateUserBody = z.object({
  clientIds: z.array(z.number().int().positive()).optional(),
});

/**
 * Generate a cryptographically strong random password using a URL-safe
 * alphabet (no ambiguous characters). 20 characters from a 64-char alphabet
 * yields ~120 bits of entropy, which makes the probability of the result
 * appearing in HaveIBeenPwned effectively zero. This is what prevents
 * Clerk's sign-in-time breach check from rejecting the password in practice.
 */
function generatePassword(): string {
  // Alphabet chosen to avoid 0/O/1/l/I confusion when shared verbally.
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
  const bytes = randomBytes(20);
  let out = "";
  for (let i = 0; i < 20; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

interface TeamUserPayload {
  id: string;
  username: string | null;
  role: (typeof USER_ROLES)[number];
  clientIds: number[];
  createdAt: string;
}

async function loadTeamUsers(): Promise<TeamUserPayload[]> {
  const externals = await db
    .select()
    .from(usersTable)
    .where(inArray(usersTable.role, ["manager", "client_user"]));

  if (externals.length === 0) return [];

  const userIds = externals.map((u) => u.id);
  const assignments = await db
    .select()
    .from(userClientsTable)
    .where(inArray(userClientsTable.userId, userIds));

  const byUser = new Map<string, number[]>();
  for (const a of assignments) {
    const list = byUser.get(a.userId) ?? [];
    list.push(a.clientId);
    byUser.set(a.userId, list);
  }

  return externals
    .map((u) => ({
      id: u.id,
      username: u.username,
      role: u.role,
      clientIds: byUser.get(u.id) ?? [],
      createdAt: u.createdAt.toISOString(),
    }))
    .sort((a, b) => (a.username ?? "").localeCompare(b.username ?? ""));
}

type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

async function replaceAssignments(
  userId: string,
  role: (typeof USER_ROLES)[number],
  clientIds: number[],
  executor: DbExecutor = db,
): Promise<void> {
  // Validate every client exists
  if (clientIds.length > 0) {
    const found = await executor
      .select({ id: clientsTable.id })
      .from(clientsTable)
      .where(inArray(clientsTable.id, clientIds));
    if (found.length !== new Set(clientIds).size) {
      throw new Error("One or more client IDs do not exist");
    }
  }
  if (role === "client_user" && clientIds.length !== 1) {
    throw new Error("client_user must be assigned to exactly one client");
  }

  await executor.delete(userClientsTable).where(eq(userClientsTable.userId, userId));
  if (clientIds.length > 0) {
    await executor
      .insert(userClientsTable)
      .values(clientIds.map((clientId) => ({ userId, clientId })));
  }
}

router.get("/users", async (_req, res): Promise<void> => {
  try {
    const users = await loadTeamUsers();
    res.json(users);
  } catch (err) {
    logger.error({ err }, "Failed to list team users");
    res.status(500).json({ error: "Failed to list users" });
  }
});

router.post("/users", async (req, res): Promise<void> => {
  const parsed = CreateUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }
  const { username, role, clientIds } = parsed.data;
  if (role === "client_user" && clientIds.length !== 1) {
    res.status(400).json({ error: "Client users must be assigned to exactly one client" });
    return;
  }

  const password = generatePassword();

  let clerkUserId: string | null = null;
  try {
    // Send a synthesized email even though portal sign-in uses username only.
    // External Clerk tenants validate email constraints on the admin
    // createUser endpoint regardless of whether "Sign-up with email" is
    // disabled in the dashboard, so we always pass one. The Clerk dashboard
    // must have "Verify at sign-up" turned OFF for the email tab - we never
    // actually use this address.
    const syntheticEmail = `${username.toLowerCase()}@users.datalens.app`;
    const clerkUser = await clerkClient.users.createUser({
      username,
      emailAddress: [syntheticEmail],
      password,
      skipPasswordChecks: true,
    });
    clerkUserId = clerkUser.id;

    await db.transaction(async (tx) => {
      await tx.insert(usersTable).values({
        id: clerkUser.id,
        username,
        role,
      });
      await replaceAssignments(clerkUser.id, role, clientIds, tx);
    });

    const [created] = await loadTeamUsersByIds([clerkUser.id]);
    res.status(201).json({ ...created, password });
  } catch (err) {
    logger.error({ err }, "Failed to create team user");
    // Best-effort cleanup if Clerk user was created but DB failed.
    if (clerkUserId) {
      try {
        await clerkClient.users.deleteUser(clerkUserId);
      } catch (cleanupErr) {
        logger.error({ cleanupErr, clerkUserId }, "Failed to roll back Clerk user");
      }
    }
    res.status(400).json({ error: formatClerkError(err, "Failed to create user") });
  }
});

/**
 * Clerk's Node SDK throws errors with a `.errors` array containing
 * `{ code, message, longMessage, meta }`. The default `.message` is a
 * generic "Unprocessable Entity" - useless for diagnosing why Clerk
 * rejected the request. Expand into a human-readable summary.
 */
function formatClerkError(err: unknown, fallback: string): string {
  if (
    err &&
    typeof err === "object" &&
    "errors" in err &&
    Array.isArray((err as { errors: unknown }).errors)
  ) {
    const errors = (err as { errors: { message?: string; longMessage?: string; code?: string }[] }).errors;
    const parts = errors
      .map((e) => e.longMessage || e.message || e.code)
      .filter(Boolean) as string[];
    if (parts.length > 0) return parts.join("; ");
  }
  return err instanceof Error ? err.message : fallback;
}

async function loadTeamUsersByIds(ids: string[]): Promise<TeamUserPayload[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select()
    .from(usersTable)
    .where(inArray(usersTable.id, ids));
  const assignments = await db
    .select()
    .from(userClientsTable)
    .where(inArray(userClientsTable.userId, ids));
  const byUser = new Map<string, number[]>();
  for (const a of assignments) {
    const list = byUser.get(a.userId) ?? [];
    list.push(a.clientId);
    byUser.set(a.userId, list);
  }
  return rows.map((u) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    clientIds: byUser.get(u.id) ?? [],
    createdAt: u.createdAt.toISOString(),
  }));
}

router.patch("/users/:id", async (req, res): Promise<void> => {
  const userId = req.params.id;
  const parsed = UpdateUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }
  try {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    if (!user || user.role === "owner") {
      res.status(404).json({ error: "User not found" });
      return;
    }
    if (parsed.data.clientIds) {
      await replaceAssignments(userId, user.role, parsed.data.clientIds);
    }
    const [updated] = await loadTeamUsersByIds([userId]);
    res.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update user";
    res.status(400).json({ error: message });
  }
});

router.post("/users/:id/password", async (req, res): Promise<void> => {
  const userId = req.params.id;
  try {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    if (!user || user.role === "owner") {
      res.status(404).json({ error: "User not found" });
      return;
    }
    const password = generatePassword();
    await clerkClient.users.updateUser(userId, {
      password,
      skipPasswordChecks: true,
      signOutOfOtherSessions: true,
    });
    res.json({ ok: true, password });
  } catch (err) {
    logger.error({ err, userId }, "Failed to reset password");
    res.status(400).json({ error: formatClerkError(err, "Failed to reset password") });
  }
});

router.delete("/users/:id", async (req, res): Promise<void> => {
  const userId = req.params.id;
  try {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    if (!user || user.role === "owner") {
      res.status(404).json({ error: "User not found" });
      return;
    }
    try {
      await clerkClient.users.deleteUser(userId);
    } catch (err) {
      logger.warn({ err, userId }, "Clerk deleteUser failed - proceeding with local cleanup");
    }
    await db.delete(usersTable).where(eq(usersTable.id, userId));
    res.status(204).send();
  } catch (err) {
    logger.error({ err, userId }, "Failed to delete user");
    res.status(500).json({ error: "Failed to delete user" });
  }
});

export default router;
