/**
 * Authenticated user identity / role endpoint.
 * Used by the frontend to drive role-aware navigation and redirects.
 */
import { Router } from "express";
import { requireAuth } from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";

const router = Router();

router.get("/", requireAuth, (req, res) => {
  const r = req as AuthenticatedRequest;
  res.json({
    userId: r.userId,
    role: r.userRole,
    // For owners, omit the field entirely — they implicitly have access to all
    // clients and the UI should not gate anything on this list.
    assignedClientIds: r.userRole === "owner" ? null : r.assignedClientIds ?? [],
  });
});

export default router;
