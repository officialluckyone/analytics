import { Router } from "express";
import { db } from "@workspace/db";
import {
  clientsTable,
  clientCredentialsTable,
  insertClientSchema,
  insertClientCredentialsSchema,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import {
  requireAuth,
  requireOwner,
  userCanAccessClient,
} from "../middlewares/requireAuth";
import type { AuthenticatedRequest } from "../middlewares/requireAuth";
import { ObjectStorageService } from "../lib/objectStorage";
import { logger } from "../lib/logger";
import { analyticsCache } from "../lib/cache";

const router = Router();

router.get("/", requireAuth, async (req, res) => {
  try {
    const r = req as AuthenticatedRequest;
    const baseQuery = db
      .select({
        id: clientsTable.id,
        name: clientsTable.name,
        domain: clientsTable.domain,
        gtmId: clientsTable.gtmId,
        metaPixelId: clientsTable.metaPixelId,
        logoUrl: clientsTable.logoUrl,
        currency: clientsTable.currency,
        createdAt: clientsTable.createdAt,
        updatedAt: clientsTable.updatedAt,
      })
      .from(clientsTable);

    const clients =
      r.userRole === "owner"
        ? await baseQuery.orderBy(clientsTable.name)
        : r.assignedClientIds && r.assignedClientIds.length > 0
          ? await baseQuery
              .where(inArray(clientsTable.id, r.assignedClientIds))
              .orderBy(clientsTable.name)
          : [];

    // Fetch presence of credential rows - only expose a boolean, never raw token fields
    const configuredClientIds = new Set(
      (
        await db
          .select({ clientId: clientCredentialsTable.clientId })
          .from(clientCredentialsTable)
      ).map((r) => r.clientId),
    );

    const clientsWithFlag = clients.map((c) => ({
      ...c,
      credentialsConfigured: configuredClientIds.has(c.id),
    }));

    res.json(clientsWithFlag);
  } catch (_err) {
    res.status(500).json({ error: "Failed to fetch clients" });
  }
});

router.post("/", requireAuth, requireOwner, async (req, res): Promise<void> => {
  try {
    const parsed = insertClientSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
      return;
    }
    const [client] = await db
      .insert(clientsTable)
      .values(parsed.data)
      .returning();
    res.status(201).json(client);
  } catch (_err) {
    res.status(500).json({ error: "Failed to create client" });
  }
});

router.get("/:id", requireAuth, async (req, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid client ID" });
      return;
    }

    if (!userCanAccessClient(req as AuthenticatedRequest, id)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const [client] = await db
      .select()
      .from(clientsTable)
      .where(eq(clientsTable.id, id))
      .limit(1);

    if (!client) {
      res.status(404).json({ error: "Client not found" });
      return;
    }

    // Only the owner sees raw credentials (which contain secrets/IDs they
    // need for the Settings page). Non-owners get the client record only.
    const role = (req as AuthenticatedRequest).userRole;
    if (role !== "owner") {
      res.json({ ...client, credentials: null });
      return;
    }

    const [credentials] = await db
      .select()
      .from(clientCredentialsTable)
      .where(eq(clientCredentialsTable.clientId, id))
      .limit(1);

    res.json({ ...client, credentials: credentials ?? null });
  } catch (_err) {
    res.status(500).json({ error: "Failed to fetch client" });
  }
});

router.put("/:id", requireAuth, requireOwner, async (req, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid client ID" });
      return;
    }

    const { credentials: credData, ...clientData } = req.body;

    const clientParsed = insertClientSchema.partial().safeParse(clientData);
    if (!clientParsed.success) {
      res.status(400).json({ error: "Invalid input", details: clientParsed.error.issues });
      return;
    }

    const [existing] = await db
      .select({ logoUrl: clientsTable.logoUrl })
      .from(clientsTable)
      .where(eq(clientsTable.id, id))
      .limit(1);

    const [updated] = await db
      .update(clientsTable)
      .set({ ...clientParsed.data, updatedAt: new Date() })
      .where(eq(clientsTable.id, id))
      .returning();

    if (
      existing?.logoUrl &&
      "logoUrl" in clientParsed.data &&
      existing.logoUrl !== clientParsed.data.logoUrl
    ) {
      const objectStorage = new ObjectStorageService();
      try {
        await objectStorage.deleteObjectEntity(existing.logoUrl);
      } catch (err) {
        logger.error({ err, clientId: id, logoUrl: existing.logoUrl }, "Failed to delete old logo object from storage");
      }
    }

    if (!updated) {
      res.status(404).json({ error: "Client not found" });
      return;
    }

    if (credData) {
      const credParsed = insertClientCredentialsSchema
        .partial()
        .omit({ clientId: true })
        .safeParse(credData);
      if (!credParsed.success) {
        res.status(400).json({ error: "Invalid credentials input", details: credParsed.error.issues });
        return;
      }
      if (credParsed.success) {
        const existing = await db
          .select()
          .from(clientCredentialsTable)
          .where(eq(clientCredentialsTable.clientId, id))
          .limit(1);
        if (existing.length > 0) {
          await db
            .update(clientCredentialsTable)
            .set({ ...credParsed.data, updatedAt: new Date() })
            .where(eq(clientCredentialsTable.clientId, id));
        } else {
          await db
            .insert(clientCredentialsTable)
            .values({ clientId: id, ...credParsed.data });
        }
      }
    }

    const [credentials] = await db
      .select()
      .from(clientCredentialsTable)
      .where(eq(clientCredentialsTable.clientId, id))
      .limit(1);

    // Bust any cached analytics payloads for this client so the new settings
    // (allowed countries, self-referral domains, conversion event map, etc.)
    // take effect on the next fetch instead of waiting for the 15-min TTL.
    invalidateClientAnalyticsCache(id);

    res.json({ ...updated, credentials: credentials ?? null });
  } catch (_err) {
    res.status(500).json({ error: "Failed to update client" });
  }
});

/**
 * Cache keys follow the shape `<scope>:<clientId>:...` (see analyticsCache
 * usage in routes/analytics.ts). Match on `:${clientId}:` so we drop every
 * entry for this client across analytics, summary, webforms, ads, and raw.
 */
function invalidateClientAnalyticsCache(clientId: number): void {
  const needle = `:${clientId}:`;
  analyticsCache.deleteWhere((key) => key.includes(needle));
}

router.delete("/:id", requireAuth, requireOwner, async (req, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid client ID" });
      return;
    }

    const [existing] = await db
      .select({ logoUrl: clientsTable.logoUrl })
      .from(clientsTable)
      .where(eq(clientsTable.id, id))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "Client not found" });
      return;
    }

    await db.delete(clientsTable).where(eq(clientsTable.id, id));

    if (existing.logoUrl) {
      const objectStorage = new ObjectStorageService();
      try {
        await objectStorage.deleteObjectEntity(existing.logoUrl);
      } catch (err) {
        logger.error({ err, clientId: id, logoUrl: existing.logoUrl }, "Failed to delete logo object from storage during client deletion");
      }
    }

    res.status(204).send();
  } catch (_err) {
    res.status(500).json({ error: "Failed to delete client" });
  }
});

export default router;
