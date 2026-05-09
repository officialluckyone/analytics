import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildPdfExport } from "./export";
import type { SummaryData } from "@workspace/api-client-react";

const minimalSummary: SummaryData = {
  period: { label: "May 2026", startDate: "2026-05-01", endDate: "2026-05-31" },
  client: { id: 1, name: "ACME Corp" },
  totalTraffic: 1000,
  totalConversions: 50,
  conversionRate: 5.0,
  totalAdSpend: 2000,
  costPerLead: 40,
  ga4: { error: true, platform: "GA4", message: "not configured" },
  googleAds: { error: true, platform: "Google Ads", message: "not configured" },
  metaAds: { error: true, platform: "Meta Ads", message: "not configured" },
  webforms: { error: true, platform: "Webforms", message: "not configured" },
};

describe("buildPdfExport logo handling", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("produces a PDF document without a logo when no logoUrl is provided", async () => {
    const doc = await buildPdfExport(minimalSummary, "ACME Corp", "May 2026", null);
    expect(doc).toBeDefined();
    expect(typeof doc.save).toBe("function");
  });

  it("produces a PDF document without a logo when logoUrl is undefined", async () => {
    const doc = await buildPdfExport(minimalSummary, "ACME Corp", "May 2026");
    expect(doc).toBeDefined();
    expect(typeof doc.save).toBe("function");
  });

  it("falls back gracefully when fetch fails for the logo URL", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));
    const doc = await buildPdfExport(minimalSummary, "ACME Corp", "May 2026", "https://example.com/logo.png");
    expect(doc).toBeDefined();
    expect(typeof doc.save).toBe("function");
  });

  it("falls back gracefully when fetch returns a non-ok response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, blob: vi.fn() } as unknown as Response),
    );
    const doc = await buildPdfExport(minimalSummary, "ACME Corp", "May 2026", "https://example.com/logo.png");
    expect(doc).toBeDefined();
    expect(typeof doc.save).toBe("function");
  });

  it("completes successfully when fetch and FileReader both succeed (logo embedded path)", async () => {
    const pngDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg==";

    const mockBlob = new Blob(["fake-png"], { type: "image/png" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        blob: vi.fn().mockResolvedValue(mockBlob),
      } as unknown as Response),
    );

    const originalFileReader = globalThis.FileReader;
    const MockFileReader = vi.fn(function (this: FileReader) {
      this.onload = null as unknown as typeof this.onload;
      this.onerror = null as unknown as typeof this.onerror;
      this.result = pngDataUrl;
      this.readAsDataURL = vi.fn(() => {
        setTimeout(() => {
          if (typeof this.onload === "function") {
            (this.onload as EventListener)(new Event("load"));
          }
        }, 0);
      });
    });
    vi.stubGlobal("FileReader", MockFileReader);

    const doc = await buildPdfExport(minimalSummary, "ACME Corp", "May 2026", "https://example.com/logo.png");

    expect(doc).toBeDefined();
    expect(typeof doc.save).toBe("function");
    expect(MockFileReader).toHaveBeenCalled();

    vi.stubGlobal("FileReader", originalFileReader);
  });
});
