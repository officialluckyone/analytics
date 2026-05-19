import { useGetClient, getGetClientQueryKey } from "@workspace/api-client-react";

export function useClientCurrency(clientId: number): string {
  const { data } = useGetClient(clientId, {
    query: { enabled: !!clientId, queryKey: getGetClientQueryKey(clientId) },
  });
  return data?.currency ?? "AUD";
}

export const CURRENCY_OPTIONS: { code: string; label: string }[] = [
  { code: "AUD", label: "AUD — Australian Dollar" },
  { code: "IDR", label: "IDR — Indonesian Rupiah" },
  { code: "USD", label: "USD — US Dollar" },
  { code: "EUR", label: "EUR — Euro" },
  { code: "GBP", label: "GBP — British Pound" },
  { code: "SGD", label: "SGD — Singapore Dollar" },
  { code: "MYR", label: "MYR — Malaysian Ringgit" },
  { code: "NZD", label: "NZD — New Zealand Dollar" },
];

const SYMBOLS: Record<string, string> = {
  AUD: "$",
  USD: "$",
  SGD: "$",
  NZD: "$",
  IDR: "Rp ",
  EUR: "€",
  GBP: "£",
  MYR: "RM",
};

const DECIMALS: Record<string, number> = {
  IDR: 0,
};

const LOCALES: Record<string, string> = {
  IDR: "id-ID",
};

export function currencySymbol(code: string | null | undefined): string {
  if (!code) return "$";
  return SYMBOLS[code] ?? code + " ";
}

export function formatMoney(
  n: number | null | undefined,
  currency: string | null | undefined = "AUD",
): string {
  if (n == null || !isFinite(n)) return "—";
  const code = currency || "AUD";
  const decimals = DECIMALS[code] ?? 2;
  const locale = LOCALES[code] ?? "en-AU";
  const value = decimals === 0 ? Math.round(n) : n;
  return currencySymbol(code) + value.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
