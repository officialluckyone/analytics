import type {
  SummaryData,
  GA4Data,
  GoogleAdsData,
  MetaAdsData,
  SheetsData,
  PlatformError,
} from "@workspace/api-client-react";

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
