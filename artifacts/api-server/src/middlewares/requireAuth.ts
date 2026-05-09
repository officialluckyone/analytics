import { getAuth } from "@clerk/express";
import type { Request, Response, NextFunction } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";

export interface AuthenticatedRequest extends Request {
  userId: string;
}

export const requireAuth = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const auth = getAuth(req);
  const userId = auth?.sessionClaims?.userId || auth?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  (req as AuthenticatedRequest).userId = userId as string;

  // Upsert user record on every authenticated request (no-op if already exists).
  // Fire-and-forget — we never block the request on this.
  db.insert(usersTable)
    .values({ id: userId as string })
    .onConflictDoNothing()
    .catch(() => {
      // Non-critical — do not surface DB errors to client
    });

  next();
};
