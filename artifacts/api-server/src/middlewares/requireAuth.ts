import { getAuth, clerkClient } from "@clerk/express";
import type { Request, Response, NextFunction } from "express";
import { db } from "@workspace/db";
import { usersTable, userClientsTable, type UserRole } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

export interface AuthenticatedRequest extends Request {
  userId: string;
  userRole: UserRole;
  /**
   * Client IDs this user is allowed to access.
   * - owner: undefined (means "all clients")
   * - manager: array of explicitly assigned client IDs (may be empty)
   * - client_user: array of length 1 (their assigned client)
   */
  assignedClientIds?: number[];
}

/**
 * Authenticates the request, then loads the user's role and assigned client
 * IDs onto the request.
 *
 * Owner bootstrap: ONLY the very first authenticated user - when the users
 * table is empty - is provisioned as the owner. Every subsequent first-time
 * Clerk login must have been pre-provisioned via the owner-only Team page
 * (which inserts a row with role manager/client_user before the user signs
 * in). Any unknown Clerk user that lands here without an existing row is
 * rejected with 403 to prevent privilege escalation by self-sign-up.
 */
export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const auth = getAuth(req);
  const userId = (auth?.sessionClaims?.userId || auth?.userId) as
    | string
    | undefined;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    let [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);

    if (!user) {
      // Only allow bootstrap when the users table is completely empty.
      // The INSERT is gated on a NOT EXISTS sub-select in a single
      // statement so concurrent requests from different identities can't
      // each insert themselves as owner.
      await db.execute(sql`
        INSERT INTO ${usersTable} (id, role)
        SELECT ${userId}, 'owner'
        WHERE NOT EXISTS (SELECT 1 FROM ${usersTable})
        ON CONFLICT (id) DO NOTHING
      `);

      // Always re-read regardless of what the INSERT returned. Two parallel
      // requests from the SAME Clerk identity will race: the first wins the
      // INSERT, the second's NOT EXISTS evaluates false and inserts no row,
      // but the row DOES now exist for this userId and we should accept it.
      [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);

      if (!user) {
        // The table already has other users (so this Clerk identity was
        // not pre-provisioned) or another concurrent request inserted a
        // different bootstrap owner. Either way: deny.
        res.status(403).json({
          error:
            "Your account isn't provisioned for this workspace. Please ask the workspace owner to invite you.",
        });
        return;
      }
    }

    const authedReq = req as AuthenticatedRequest;
    authedReq.userId = userId;
    authedReq.userRole = user.role;

    if (user.role !== "owner") {
      const assignments = await db
        .select({ clientId: userClientsTable.clientId })
        .from(userClientsTable)
        .where(eq(userClientsTable.userId, userId));
      authedReq.assignedClientIds = assignments.map((a) => a.clientId);
    }

    next();
  } catch (err) {
    res.status(500).json({ error: "Failed to load user" });
  }
};

/**
 * Only owners may proceed. Use for settings / mutation endpoints.
 */
export const requireOwner = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const role = (req as AuthenticatedRequest).userRole;
  if (role !== "owner") {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  next();
};

/**
 * Returns true if the authenticated user has access to the given client.
 * Owners always do; managers/client_users must have an explicit assignment.
 */
export function userCanAccessClient(
  req: AuthenticatedRequest,
  clientId: number,
): boolean {
  if (req.userRole === "owner") return true;
  return (req.assignedClientIds ?? []).includes(clientId);
}

export { clerkClient };
