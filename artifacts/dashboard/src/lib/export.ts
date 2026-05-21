import type {
  SummaryData,
  GA4Data,
  GoogleAdsData,
  MetaAdsData,
  SheetsData,
  PlatformError,
} from "@workspace/api-client-react";
import { jsPDF } from "jspdf";

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

const CSV_FORMULA_CHARS = /^[=+\-@\t\r]/;

function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (CSV_FORMULA_CHARS.test(s)) {
    s = "'" + s;
  }
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r") || s.includes("\t")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvRow(cells: (string | number | null | undefined)[]): string {
  return cells.map(csvEscape).join(",");
}

function sectionHeader(title: string): string {
  return `\n--- ${title} ---`;
}

export function buildCsvExport(summary: SummaryData): string {
  const lines: string[] = [];

  lines.push(sectionHeader("SUMMARY"));
  lines.push(csvRow(["Period", "Start Date", "End Date"]));
  lines.push(csvRow([summary.period.label, summary.period.startDate, summary.period.endDate]));
  lines.push("");
  lines.push(csvRow(["Total Traffic (Sessions)", "Total Conversions", "Conv. Rate (%)", "Ad Spend (AUD)", "Cost / Lead (AUD)"]));
  lines.push(
    csvRow([
      summary.totalTraffic,
      summary.totalConversions,
      summary.conversionRate.toFixed(2),
      summary.totalAdSpend.toFixed(2),
      summary.costPerLead != null ? summary.costPerLead.toFixed(2) : "",
    ])
  );

  if (!isPlatformError(summary.ga4)) {
    const ga4 = summary.ga4 as GA4Data;
    lines.push(sectionHeader("GOOGLE ANALYTICS 4"));
    lines.push(csvRow(["Sessions", "Active Users", "Conversions", "Conv. Rate (%)"]));
    lines.push(
      csvRow([
        ga4.sessions,
        ga4.activeUsers,
        ga4.conversions,
        ga4.conversionRate.toFixed(2),
      ])
    );
    if (ga4.conversionsByEvent.length > 0) {
      lines.push("");
      lines.push(csvRow(["Event Name", "Label", "Count"]));
      for (const ev of ga4.conversionsByEvent) {
        lines.push(csvRow([ev.eventName, ev.label, ev.count]));
      }
    }
  }

  if (!isPlatformError(summary.googleAds)) {
    const ads = summary.googleAds as GoogleAdsData;
    lines.push(sectionHeader("GOOGLE ADS"));
    lines.push(csvRow(["Spend (USD)", "Clicks", "Impressions", "CPC (USD)", "CPM (USD)", "CTR (%)", "Campaigns"]));
    lines.push(
      csvRow([
        ads.spendUsd.toFixed(2),
        ads.clicks,
        ads.impressions,
        ads.cpc.toFixed(2),
        ads.cpm.toFixed(2),
        ads.ctr.toFixed(2),
        ads.campaigns,
      ])
    );
  }

  if (!isPlatformError(summary.metaAds)) {
    const meta = summary.metaAds as MetaAdsData;
    lines.push(sectionHeader("META ADS"));
    lines.push(csvRow(["Spend (USD)", "Clicks", "Impressions", "Reach", "CPC (USD)", "CPM (USD)", "CTR (%)"]));
    lines.push(
      csvRow([
        meta.spendUsd.toFixed(2),
        meta.clicks,
        meta.impressions,
        meta.reach,
        meta.cpc.toFixed(2),
        meta.cpm.toFixed(2),
        meta.ctr.toFixed(2),
      ])
    );
  }

  if (!isPlatformError(summary.webforms)) {
    const sheets = summary.webforms as SheetsData;
    lines.push(sectionHeader("WEBFORM SUBMISSIONS"));
    lines.push(csvRow(["Date", "Form Name", "Contact Name", "Email", "Phone", "Notes"]));
    if (sheets.submissions.length === 0) {
      lines.push(csvRow(["No submissions in this period", "", "", "", "", ""]));
    } else {
      for (const sub of sheets.submissions) {
        lines.push(csvRow([sub.date, sub.formName, sub.contactName, sub.email, sub.phone, sub.notes]));
      }
    }
  }

  return lines.join("\n");
}

export function downloadCsv(content: string, filename: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildExportFilename(clientName: string, periodLabel: string): string {
  const safeName = clientName.replace(/[^a-zA-Z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
  const safePeriod = periodLabel.replace(/[^a-zA-Z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
  return `${safeName}_${safePeriod}.csv`;
}

export function buildPdfExportFilename(clientName: string, periodLabel: string): string {
  const safeName = clientName.replace(/[^a-zA-Z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
  const safePeriod = periodLabel.replace(/[^a-zA-Z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
  return `${safeName}_${safePeriod}.pdf`;
}

const BRAND_DARK = [23, 32, 51] as [number, number, number];
const BRAND_MID = [100, 116, 139] as [number, number, number];
const BRAND_ACCENT = [59, 130, 246] as [number, number, number];
const BRAND_LIGHT = [248, 250, 252] as [number, number, number];
const WHITE = [255, 255, 255] as [number, number, number];

function fmtAUD(n: number) {
  return "A$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtUSD(n: number) {
  return "US$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtNum(n: number) {
  return n.toLocaleString("en-AU");
}

function fmtPct(n: number) {
  return n.toFixed(2) + "%";
}

export async function buildPdfExport(summary: SummaryData, clientName: string, periodLabel: string, clientLogoUrl?: string | null): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginL = 14;
  const marginR = 14;
  const contentW = pageW - marginL - marginR;
  let y = 0;

  let logoDataUrl: string | null = null;
  let logoFormat: string = "PNG";
  if (clientLogoUrl) {
    try {
      const resp = await fetch(clientLogoUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        const contentType = blob.type || "image/png";
        if (contentType.includes("svg")) {
          logoDataUrl = null;
        } else {
          logoFormat = contentType.includes("jpeg") || contentType.includes("jpg") ? "JPEG" : "PNG";
          logoDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        }
      }
    } catch {
      logoDataUrl = null;
    }
  }

  function checkPageBreak(needed: number) {
    if (y + needed > pageH - 16) {
      doc.addPage();
      y = 16;
    }
  }

  function drawHeader() {
    doc.setFillColor(...BRAND_DARK);
    doc.rect(0, 0, pageW, 22, "F");

    const logoAreaW = 28;
    let textStartX = marginL;

    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, logoFormat, marginL, 3, logoAreaW, 16);
        textStartX = marginL + logoAreaW + 4;
      } catch {
        textStartX = marginL;
      }
    }

    doc.setFontSize(13);
    doc.setTextColor(...WHITE);
    doc.setFont("helvetica", "bold");
    doc.text(clientName, textStartX, 10);
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(203, 213, 225);
    doc.text(`Performance Report  ·  ${periodLabel}`, textStartX, 16.5);
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...BRAND_ACCENT);
    doc.text("DataLens", pageW - marginR, 10, { align: "right" });
    const genDate = new Date().toLocaleDateString("en-AU", { day: "2-digit", month: "short", year: "numeric" });
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(203, 213, 225);
    doc.text(`Generated ${genDate}`, pageW - marginR, 16.5, { align: "right" });
    y = 30;
  }

  function drawSectionTitle(title: string) {
    checkPageBreak(14);
    doc.setFillColor(...BRAND_ACCENT);
    doc.rect(marginL, y, 3, 7, "F");
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...BRAND_DARK);
    doc.text(title, marginL + 6, y + 5.5);
    y += 11;
  }

  function drawMetricRow(pairs: { label: string; value: string }[], columns = 3) {
    checkPageBreak(18);
    const cellW = contentW / columns;
    const cellH = 14;

    pairs.forEach((pair, i) => {
      const col = i % columns;
      const row = Math.floor(i / columns);
      if (col === 0 && row > 0) {
        checkPageBreak(cellH);
      }
      const x = marginL + col * cellW;
      const rowY = y + row * (cellH + 2);

      doc.setFillColor(...BRAND_LIGHT);
      doc.roundedRect(x, rowY, cellW - 2, cellH, 1.5, 1.5, "F");

      doc.setFontSize(7);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...BRAND_MID);
      doc.text(pair.label.toUpperCase(), x + 4, rowY + 4.5);

      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...BRAND_DARK);
      doc.text(pair.value, x + 4, rowY + 10.5);
    });

    const rows = Math.ceil(pairs.length / columns);
    y += rows * (cellH + 2) + 4;
  }

  function drawTableHeader(headers: string[], widths: number[], hh: number) {
    doc.setFillColor(...BRAND_DARK);
    doc.rect(marginL, y, contentW, hh, "F");
    doc.setFontSize(7);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...WHITE);
    let cx = marginL;
    headers.forEach((h, i) => {
      doc.text(h, cx + 2, y + 5);
      cx += widths[i];
    });
    y += hh;
  }

  function drawTable(headers: string[], rows: string[][], colWidths?: number[]) {
    if (rows.length === 0) return;
    const hh = 7;
    const rh = 6;
    const widths = colWidths ?? headers.map(() => contentW / headers.length);

    checkPageBreak(hh + rh);
    drawTableHeader(headers, widths, hh);

    let currentPage = doc.getCurrentPageInfo().pageNumber;

    rows.forEach((row, ri) => {
      checkPageBreak(rh);
      const newPage = doc.getCurrentPageInfo().pageNumber;
      if (newPage !== currentPage) {
        currentPage = newPage;
        drawTableHeader(headers, widths, hh);
      }
      if (ri % 2 === 0) {
        doc.setFillColor(...BRAND_LIGHT);
        doc.rect(marginL, y, contentW, rh, "F");
      }
      doc.setFontSize(7);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...BRAND_DARK);
      let cx = marginL;
      row.forEach((cell, ci) => {
        const maxW = widths[ci] - 4;
        const truncated = doc.splitTextToSize(String(cell ?? ""), maxW)[0] ?? "";
        doc.text(truncated, cx + 2, y + 4.2);
        cx += widths[ci];
      });
      y += rh;
    });
    y += 6;
  }

  function drawDivider() {
    checkPageBreak(6);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginL, y, pageW - marginR, y);
    y += 5;
  }

  function addPageFooters() {
    const pageCount = doc.getNumberOfPages();
    for (let p = 1; p <= pageCount; p++) {
      doc.setPage(p);
      doc.setFontSize(7);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...BRAND_MID);
      doc.text(`${clientName}  ·  ${periodLabel}`, marginL, pageH - 7);
      doc.text("DataLens", pageW / 2, pageH - 7, { align: "center" });
      doc.text(`Page ${p} of ${pageCount}`, pageW - marginR, pageH - 7, { align: "right" });
    }
  }

  drawHeader();

  drawSectionTitle("Summary");
  drawMetricRow([
    { label: "Total Traffic", value: fmtNum(summary.totalTraffic) },
    { label: "Total Conversions", value: fmtNum(summary.totalConversions) },
    { label: "Conversion Rate", value: fmtPct(summary.conversionRate) },
    { label: "Ad Spend (AUD)", value: fmtAUD(summary.totalAdSpend) },
    { label: "Cost / Lead (AUD)", value: summary.costPerLead != null ? fmtAUD(summary.costPerLead) : "-" },
    { label: "Report Period", value: summary.period.label },
  ], 3);

  drawDivider();

  if (!isPlatformError(summary.ga4)) {
    const ga4 = summary.ga4 as GA4Data;
    drawSectionTitle("Google Analytics 4 - Traffic & Conversions");
    drawMetricRow([
      { label: "Sessions", value: fmtNum(ga4.sessions) },
      { label: "Active Users", value: fmtNum(ga4.activeUsers) },
      { label: "Conversions", value: fmtNum(ga4.conversions) },
      { label: "Conversion Rate", value: fmtPct(ga4.conversionRate) },
    ], 4);
    if (ga4.conversionsByEvent.length > 0) {
      checkPageBreak(10);
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...BRAND_MID);
      doc.text("CONVERSIONS BY EVENT", marginL, y);
      y += 5;
      drawTable(
        ["Event Name", "Label", "Count"],
        ga4.conversionsByEvent.map((e) => [e.eventName, e.label, String(e.count)]),
        [60, 90, 32]
      );
    }
    drawDivider();
  }

  if (!isPlatformError(summary.googleAds)) {
    const ads = summary.googleAds as GoogleAdsData;
    drawSectionTitle("Google Ads");
    drawMetricRow([
      { label: "Spend (USD)", value: fmtUSD(ads.spendUsd) },
      { label: "Clicks", value: fmtNum(ads.clicks) },
      { label: "Impressions", value: fmtNum(ads.impressions) },
      { label: "CPC (USD)", value: fmtUSD(ads.cpc) },
      { label: "CPM (USD)", value: fmtUSD(ads.cpm) },
      { label: "CTR", value: fmtPct(ads.ctr) },
      { label: "Campaigns", value: String(ads.campaigns) },
    ], 3);
    drawDivider();
  }

  if (!isPlatformError(summary.metaAds)) {
    const meta = summary.metaAds as MetaAdsData;
    drawSectionTitle("Meta Ads");
    drawMetricRow([
      { label: "Spend (USD)", value: fmtUSD(meta.spendUsd) },
      { label: "Clicks", value: fmtNum(meta.clicks) },
      { label: "Impressions", value: fmtNum(meta.impressions) },
      { label: "Reach", value: fmtNum(meta.reach) },
      { label: "CPC (USD)", value: fmtUSD(meta.cpc) },
      { label: "CPM (USD)", value: fmtUSD(meta.cpm) },
      { label: "CTR", value: fmtPct(meta.ctr) },
    ], 3);
    drawDivider();
  }

  if (!isPlatformError(summary.webforms)) {
    const sheets = summary.webforms as SheetsData;
    drawSectionTitle("Webform Submissions");
    if (sheets.submissions.length === 0) {
      checkPageBreak(10);
      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...BRAND_MID);
      doc.text("No webform submissions in this period.", marginL, y);
      y += 8;
    } else {
      checkPageBreak(8);
      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...BRAND_MID);
      doc.text(`${fmtNum(sheets.total)} submission${sheets.total !== 1 ? "s" : ""} in this period`, marginL, y);
      y += 6;
      drawTable(
        ["Date", "Form", "Name", "Email", "Phone", "Notes"],
        sheets.submissions.map((s) => [s.date, s.formName, s.contactName, s.email, s.phone, s.notes ?? ""]),
        [22, 32, 30, 42, 24, 32]
      );
    }
  }

  addPageFooters();

  return doc;
}

export function downloadPdf(doc: jsPDF, filename: string): void {
  doc.save(filename);
}
