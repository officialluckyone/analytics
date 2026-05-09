import { Router } from "express";
import { db } from "@workspace/db";
import {
  clientsTable,
  clientCredentialsTable,
  insertClientSchema,
  insertClientCredentialsSchema,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router = Router();

router.get("/", requireAuth, async (_req, res) => {
  try {
    const clients = await db
      .select({
        id: clientsTable.id,
        name: clientsTable.name,
        domain: clientsTable.domain,
        gtmId: clientsTable.gtmId,
        metaPixelId: clientsTable.metaPixelId,
        createdAt: clientsTable.createdAt,
        updatedAt: clientsTable.updatedAt,
      })
      .from(clientsTable)
      .orderBy(clientsTable.name);
    res.json(clients);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch clients" });
  }
});

router.post("/", requireAuth, async (req, res) => {
  try {
    const parsed = insertClientSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    }
    const [client] = await db
      .insert(clientsTable)
      .values(parsed.data)
      .returning();
    res.status(201).json(client);
  } catch (err) {
    res.status(500).json({ error: "Failed to create client" });
  }
});

router.get("/:id", requireAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid client ID" });

    const [client] = await db
      .select()
      .from(clientsTable)
      .where(eq(clientsTable.id, id))
      .limit(1);

    if (!client) return res.status(404).json({ error: "Client not found" });

    const [credentials] = await db
      .select()
      .from(clientCredentialsTable)
      .where(eq(clientCredentialsTable.clientId, id))
      .limit(1);

    res.json({ ...client, credentials: credentials ?? null });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch client" });
  }
});

router.put("/:id", requireAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid client ID" });

    const { credentials: credData, ...clientData } = req.body;

    const clientParsed = insertClientSchema.partial().safeParse(clientData);
    if (!clientParsed.success) {
      return res.status(400).json({ error: "Invalid input", details: clientParsed.error.issues });
    }

    const [updated] = await db
      .update(clientsTable)
      .set({ ...clientParsed.data, updatedAt: new Date() })
      .where(eq(clientsTable.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: "Client not found" });

    if (credData) {
      const credParsed = insertClientCredentialsSchema.partial().omit({ clientId: true }).safeParse(credData);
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
          await db.insert(clientCredentialsTable).values({ clientId: id, ...credParsed.data });
        }
      }
    }

    const [credentials] = await db
      .select()
      .from(clientCredentialsTable)
      .where(eq(clientCredentialsTable.clientId, id))
      .limit(1);

    res.json({ ...updated, credentials: credentials ?? null });
  } catch (err) {
    res.status(500).json({ error: "Failed to update client" });
  }
});

export default router;
