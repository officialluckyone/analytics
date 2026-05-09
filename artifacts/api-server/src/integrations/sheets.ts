/**
 * Google Sheets integration using the Sheets API v4 via googleapis.
 *
 * Reads webform submission rows from the client's linked Google Sheet.
 * Expected sheet structure (row 1 = header):
 *   Column A: submission date (any parseable date string)
 *   Column B: form name
 *   Column C: name / contact name
 *   Column D: email
 *   Column E: phone (optional)
 *   Column F: message / notes (optional)
 *
 * The sheet must be shared with the Google account that authenticated via OAuth,
 * or be publicly accessible (view-only).
 *
 * Rows with a date outside the requested period are filtered out.
 * Returns up to 1000 rows to guard against runaway payloads.
 */

import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import type { DateRange } from "../lib/dateRange";

export interface WebformSubmission {
  date: string;       // ISO date string YYYY-MM-DD
  formName: string;
  contactName: string;
  email: string;
  phone: string;
  notes: string;
}

export interface SheetsData {
  submissions: WebformSubmission[];
  total: number;
  period: DateRange;
}

const MAX_ROWS = 1000;

function parseDate(raw: string): string | null {
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export async function fetchSheetsData(
  auth: OAuth2Client,
  spreadsheetId: string,
  period: DateRange,
): Promise<SheetsData> {
  const sheets = google.sheets({ version: "v4", auth });

  // Fetch up to MAX_ROWS + 1 data rows (row 2 onward = data, row 1 = header)
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `A1:F${MAX_ROWS + 1}`,
  });

  const rows = response.data.values ?? [];
  if (rows.length <= 1) {
    // Only header or empty
    return { submissions: [], total: 0, period };
  }

  // Skip header row
  const dataRows = rows.slice(1);

  const submissions: WebformSubmission[] = [];
  for (const row of dataRows) {
    const rawDate = String(row[0] ?? "").trim();
    const parsedDate = parseDate(rawDate);
    if (!parsedDate) continue;

    // Filter to requested period
    if (parsedDate < period.startDate || parsedDate > period.endDate) continue;

    submissions.push({
      date: parsedDate,
      formName: String(row[1] ?? "").trim(),
      contactName: String(row[2] ?? "").trim(),
      email: String(row[3] ?? "").trim(),
      phone: String(row[4] ?? "").trim(),
      notes: String(row[5] ?? "").trim(),
    });
  }

  // Sort descending by date (most recent first)
  submissions.sort((a, b) => b.date.localeCompare(a.date));

  return { submissions, total: submissions.length, period };
}
