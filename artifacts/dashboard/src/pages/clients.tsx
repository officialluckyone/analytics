import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Plus, Globe, ExternalLink, Search, ArrowUp, ArrowDown, ArrowUpDown, CalendarIcon } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { useMe } from "@/hooks/use-me";
import { useListClients, useGetClientSummary, getGetClientSummaryQueryKey } from "@workspace/api-client-react";
import type { SummaryData, GetClientSummaryParams } from "@workspace/api-client-react";
import { PeriodParameter } from "@workspace/api-client-react";

import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { currencySymbol } from "@/lib/currency";

function isConfigured(credentialsConfigured: boolean): boolean {
  return credentialsConfigured;
}

function fmtNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

function fmtMoneyShort(n: number, currency: string) {
  const sym = currencySymbol(currency);
  if (n === 0) return `${sym}0`;
  if (currency === "IDR") {
    if (n >= 1_000_000) return `${sym}${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${sym}${(n / 1_000).toFixed(0)}k`;
    return `${sym}${Math.round(n)}`;
  }
  if (n >= 1_000) return `${sym}${(n / 1_000).toFixed(1)}k`;
  return `${sym}${n.toFixed(0)}`;
}

interface ClientLogoProps {
  logoUrl?: string | null;
  domain: string;
  name: string;
  size?: number;
}

function ClientLogo({ logoUrl, domain, name, size = 40 }: ClientLogoProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);

  const letter = name.charAt(0).toUpperCase();
  const faviconSrc = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;

  const useUploadedLogo = !!logoUrl && !logoFailed;
  const useFavicon = !useUploadedLogo && !faviconFailed;

  if (!useUploadedLogo && !useFavicon) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-md bg-gradient-to-br from-primary/15 to-primary/5 ring-1 ring-primary/10 flex items-center justify-center text-primary font-semibold text-sm shrink-0"
      >
        {letter}
      </div>
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-md bg-white ring-1 ring-border/60 dark:ring-white/10 flex items-center justify-center shrink-0 overflow-hidden shadow-sm"
    >
      <img
        src={useUploadedLogo ? logoUrl! : faviconSrc}
        alt={name}
        onError={useUploadedLogo ? () => setLogoFailed(true) : () => setFaviconFailed(true)}
        className="w-full h-full object-contain p-1"
      />
    </div>
  );
}

type Period = "last4weeks" | "thisMonth" | "lastMonth" | "last30days" | "custom";

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: "last4weeks", label: "Last 4 weeks" },
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "last30days", label: "Last 30 days" },
  { value: "custom", label: "Custom range…" },
];

interface CustomRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

function ymd(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/**
 * Translate a UI period choice into the query params the /summary endpoint
 * understands (see artifacts/api-server/src/lib/dateRange.ts).
 *
 * - last4weeks → rolling 28-day window
 * - thisMonth  → period=monthly, month=current YYYY-MM
 * - lastMonth  → period=monthly, month=previous YYYY-MM
 * - last30days → period=custom with explicit start/end dates
 */
function periodToParams(
  period: Period,
  customRange: CustomRange | null,
): GetClientSummaryParams {
  if (period === "last4weeks") {
    return { period: PeriodParameter.last4weeks };
  }
  if (period === "thisMonth") {
    const now = new Date();
    return {
      period: PeriodParameter.monthly,
      month: `${now.getUTCFullYear()}-${pad2(now.getUTCMonth() + 1)}`,
    };
  }
  if (period === "lastMonth") {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return {
      period: PeriodParameter.monthly,
      month: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`,
    };
  }
  if (period === "custom" && customRange) {
    return {
      period: PeriodParameter.custom,
      startDate: customRange.startDate,
      endDate: customRange.endDate,
    } as GetClientSummaryParams;
  }
  // last30days (and "custom" with no range yet → fall back to a 30-day window
  // so we render something sensible until the user picks dates).
  const end = new Date();
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - 29);
  return {
    period: PeriodParameter.custom,
    startDate: ymd(start),
    endDate: ymd(end),
  } as GetClientSummaryParams;
}

interface MetricCellProps {
  label: string;
  children: React.ReactNode;
  className?: string;
}

function MetricCell({ label, children, className }: MetricCellProps) {
  return (
    <div className={cn("flex flex-col items-end gap-1 min-w-0", className)}>
      <span className="lg:hidden text-[10px] text-muted-foreground uppercase tracking-wide leading-none whitespace-nowrap">
        {label}
      </span>
      <div className="text-sm font-semibold text-foreground leading-none tabular-nums">
        {children}
      </div>
    </div>
  );
}

type SortKey = "traffic" | "conv" | "convRate" | "leads" | "spend" | "cpl";
type SortDir = "asc" | "desc";

interface SortState {
  key: SortKey;
  dir: SortDir;
}

const SORT_COLUMNS: { key: SortKey; label: string }[] = [
  { key: "traffic", label: "Traffic" },
  { key: "conv", label: "Conv." },
  { key: "convRate", label: "Conv. Rate" },
  { key: "leads", label: "Web / Phone" },
  { key: "spend", label: "Ad Spend" },
  { key: "cpl", label: "CPL" },
];

function getMetricValue(key: SortKey, summary: SummaryData | undefined): number | null {
  if (!summary) return null;
  let v: number;
  switch (key) {
    case "traffic":
      v = summary.totalTraffic;
      break;
    case "conv":
      v = summary.totalConversions;
      break;
    case "convRate":
      v = summary.conversionRate;
      break;
    case "leads":
      v = summary.webformLeads + summary.phoneCalls;
      break;
    case "spend":
      v = summary.totalAdSpend;
      break;
    case "cpl":
      v = summary.costPerLead;
      break;
  }
  // Per task: zero / missing values always sort to the bottom.
  return v > 0 ? v : null;
}

interface SortHeaderProps {
  col: { key: SortKey; label: string };
  sort: SortState | null;
  onToggle: (key: SortKey) => void;
}

function SortHeader({ col, sort, onToggle }: SortHeaderProps) {
  const active = sort?.key === col.key;
  const Icon = active ? (sort!.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={() => onToggle(col.key)}
      className={cn(
        "flex items-center justify-end gap-1 text-[10px] uppercase tracking-wide whitespace-nowrap hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1 py-0.5 -mr-1",
        active ? "text-foreground font-medium" : "text-muted-foreground",
      )}
      aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
      data-testid={`sort-header-${col.key}`}
    >
      <span>{col.label}</span>
      <Icon className={cn("w-3 h-3", active ? "opacity-100" : "opacity-50")} />
    </button>
  );
}

function hasPlatformError(
  field: SummaryData["ga4"] | SummaryData["googleAds"] | SummaryData["metaAds"] | SummaryData["webforms"] | undefined,
): boolean {
  if (!field) return false;
  return (field as { error?: boolean }).error === true;
}

function getFailingPlatforms(summary: SummaryData | undefined): string[] {
  if (!summary) return [];
  const failing: string[] = [];
  if (hasPlatformError(summary.ga4)) failing.push("GA4");
  if (hasPlatformError(summary.googleAds)) failing.push("Google Ads");
  if (hasPlatformError(summary.metaAds)) failing.push("Meta Ads");
  if (hasPlatformError(summary.webforms)) failing.push("Webforms");
  return failing;
}

interface HealthDotProps {
  configured: boolean;
  summary: SummaryData | undefined;
  loading: boolean;
}

function HealthDot({ configured, summary, loading }: HealthDotProps) {
  let color: string;
  let tooltipText: string;

  if (!configured) {
    color = "bg-muted-foreground/40";
    tooltipText = "Not connected - set up credentials in Client Settings.";
  } else if (loading || !summary) {
    color = "bg-muted-foreground/30 animate-pulse";
    tooltipText = "Checking connection…";
  } else {
    const failing = getFailingPlatforms(summary);
    if (failing.length > 0) {
      color = "bg-amber-400";
      tooltipText = `Some data is missing: ${failing.join(", ")}.`;
    } else {
      color = "bg-green-500";
      tooltipText = "All connected";
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn("inline-block w-2 h-2 rounded-full shrink-0", color)}
          aria-label={tooltipText}
        />
      </TooltipTrigger>
      <TooltipContent side="top">
        <p className="text-xs">{tooltipText}</p>
      </TooltipContent>
    </Tooltip>
  );
}

interface LeadsSplitProps {
  web: number;
  phone: number;
}

function LeadsSplit({ web, phone }: LeadsSplitProps) {
  const total = web + phone;
  const webPct = total > 0 ? (web / total) * 100 : 0;
  const phonePct = total > 0 ? (phone / total) * 100 : 0;

  return (
    <div className="flex flex-col items-end gap-1 w-full">
      <span className="text-sm font-semibold text-foreground leading-none tabular-nums">
        {fmtNum(web)} <span className="text-muted-foreground font-normal">/</span> {fmtNum(phone)}
      </span>
      {total > 0 && (
        <div className="flex w-12 h-1 rounded-full overflow-hidden bg-muted">
          <div className="bg-blue-500" style={{ width: `${webPct}%` }} />
          <div className="bg-violet-500" style={{ width: `${phonePct}%` }} />
        </div>
      )}
    </div>
  );
}

type HealthStatus = "not-connected" | "loading" | "issues" | "ok";

interface ClientRowProps {
  client: {
    id: number;
    name: string;
    domain: string;
    logoUrl?: string | null;
    currency?: string;
    credentialsConfigured: boolean;
  };
  period: Period;
  customRange: CustomRange | null;
  onHealthChange?: (clientId: number, status: HealthStatus) => void;
  onSummaryChange?: (clientId: number, summary: SummaryData | undefined) => void;
}

function MetricSkeleton() {
  return <Skeleton className="h-4 w-12" />;
}

function ClientRow({ client, period, customRange, onHealthChange, onSummaryChange }: ClientRowProps) {
  const [, navigate] = useLocation();
  const configured = isConfigured(client.credentialsConfigured);
  const currency = client.currency ?? "AUD";

  const summaryParams = periodToParams(period, customRange);
  const { data: summary, isLoading } = useGetClientSummary(
    client.id,
    summaryParams,
    {
      query: {
        enabled: configured,
        queryKey: getGetClientSummaryQueryKey(client.id, summaryParams),
        placeholderData: (prev) => prev,
      },
    },
  );

  const showSkeleton = configured && isLoading && !summary;
  const healthLoading = configured && isLoading && !summary;

  useEffect(() => {
    if (!onHealthChange) return;
    let status: HealthStatus;
    if (!configured) status = "not-connected";
    else if (healthLoading || !summary) status = "loading";
    else if (getFailingPlatforms(summary).length > 0) status = "issues";
    else status = "ok";
    onHealthChange(client.id, status);
  }, [client.id, configured, healthLoading, summary, onHealthChange]);

  useEffect(() => {
    if (!onSummaryChange) return;
    onSummaryChange(client.id, configured ? summary : undefined);
  }, [client.id, configured, summary, onSummaryChange]);

  const renderMetric = (node: React.ReactNode): React.ReactNode => {
    if (!configured) return <span className="text-muted-foreground">-</span>;
    if (showSkeleton) return <MetricSkeleton />;
    return node;
  };

  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => navigate(`/clients/${client.id}`)}
      onKeyDown={(e) => {
        if (e.key === "Enter") navigate(`/clients/${client.id}`);
      }}
      className="group relative bg-card border border-border rounded-lg px-4 py-3 cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:border-primary/40 hover:shadow-md hover:bg-gradient-to-r hover:from-primary/[0.04] hover:via-card hover:to-card dark:hover:from-primary/10 dark:hover:via-card dark:hover:to-card"
      data-testid={`row-client-${client.id}`}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[auto_minmax(180px,1.6fr)_repeat(6,minmax(76px,1fr))] gap-x-4 gap-y-3 items-center">
        {/* Logo */}
        <div className="hidden lg:block">
          <ClientLogo logoUrl={client.logoUrl} domain={client.domain} name={client.name} size={40} />
        </div>

        {/* Identity (mobile + desktop) */}
        <div className="flex items-center gap-3 min-w-0 md:col-span-1 lg:col-span-1">
          <div className="lg:hidden">
            <ClientLogo logoUrl={client.logoUrl} domain={client.domain} name={client.name} size={40} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p
                className="font-semibold text-foreground text-sm truncate"
                data-testid={`text-client-name-${client.id}`}
              >
                {client.name}
              </p>
              <HealthDot configured={configured} summary={summary} loading={healthLoading} />
            </div>
            <a
              href={`https://${client.domain}`}
              target="_blank"
              rel="noreferrer noopener"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline mt-0.5 max-w-full"
              data-testid={`link-domain-${client.id}`}
            >
              <span className="truncate">{client.domain}</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>
        </div>

        {/* Metrics - wrap to a separate row on md, inline on lg+ */}
        <div className="contents lg:contents">
          <div className="md:col-span-2 lg:col-span-6 grid grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-3 lg:gap-x-4">
            <MetricCell label="Traffic">
              {renderMetric(summary ? fmtNum(summary.totalTraffic) : "-")}
            </MetricCell>
            <MetricCell label="Conv.">
              {renderMetric(summary ? fmtNum(summary.totalConversions) : "-")}
            </MetricCell>
            <MetricCell label="Conv. Rate">
              {renderMetric(summary ? `${summary.conversionRate.toFixed(2)}%` : "-")}
            </MetricCell>
            <MetricCell label="Web / Phone" className="items-end">
              {renderMetric(
                summary ? (
                  <LeadsSplit web={summary.webformLeads} phone={summary.phoneCalls} />
                ) : (
                  "-"
                ),
              )}
            </MetricCell>
            <MetricCell label="Ad Spend">
              {renderMetric(
                summary
                  ? summary.totalAdSpend > 0
                    ? fmtMoneyShort(summary.totalAdSpend, currency)
                    : "-"
                  : "-",
              )}
            </MetricCell>
            <MetricCell label="CPL">
              {renderMetric(
                summary
                  ? summary.costPerLead > 0
                    ? fmtMoneyShort(summary.costPerLead, currency)
                    : "-"
                  : "-",
              )}
            </MetricCell>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Clients() {
  const { data: clients, isLoading, error } = useListClients();
  const { isOwner } = useMe();
  const [location, navigate] = useLocation();
  const searchString = useSearch();
  const isValidPeriod = (v: string | null): v is Period =>
    v === "last4weeks" ||
    v === "thisMonth" ||
    v === "lastMonth" ||
    v === "last30days" ||
    v === "custom";

  const isValidYmd = (v: string | null): v is string =>
    !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

  const [period, setPeriod] = useState<Period>(() => {
    const p = new URLSearchParams(searchString).get("period");
    return isValidPeriod(p) ? p : "last4weeks";
  });
  const [customRange, setCustomRange] = useState<CustomRange | null>(() => {
    const params = new URLSearchParams(searchString);
    if (params.get("period") !== "custom") return null;
    const s = params.get("start");
    const e = params.get("end");
    if (isValidYmd(s) && isValidYmd(e)) return { startDate: s, endDate: e };
    return null;
  });
  const [customPickerOpen, setCustomPickerOpen] = useState(false);

  const [search, setSearch] = useState(
    () => new URLSearchParams(searchString).get("q") ?? "",
  );
  const [setupOnly, setSetupOnly] = useState(
    () => new URLSearchParams(searchString).get("setup") === "1",
  );

  // Sync state → URL (replace so typing doesn't spam history).
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    if (search) params.set("q", search);
    else params.delete("q");
    if (setupOnly) params.set("setup", "1");
    else params.delete("setup");
    if (period !== "last4weeks") params.set("period", period);
    else params.delete("period");
    if (period === "custom" && customRange) {
      params.set("start", customRange.startDate);
      params.set("end", customRange.endDate);
    } else {
      params.delete("start");
      params.delete("end");
    }
    const next = params.toString();
    if (next === searchString) return;
    navigate(location + (next ? `?${next}` : ""), { replace: true });
  }, [search, setupOnly, period, customRange, searchString, location, navigate]);

  // Sync URL → state (back/forward navigation).
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const q = params.get("q") ?? "";
    const setup = params.get("setup") === "1";
    const p = params.get("period");
    const nextPeriod: Period = isValidPeriod(p) ? p : "last4weeks";
    const s = params.get("start");
    const e = params.get("end");
    const nextRange: CustomRange | null =
      nextPeriod === "custom" && isValidYmd(s) && isValidYmd(e)
        ? { startDate: s, endDate: e }
        : null;
    setSearch((prev) => (prev === q ? prev : q));
    setSetupOnly((prev) => (prev === setup ? prev : setup));
    setPeriod((prev) => (prev === nextPeriod ? prev : nextPeriod));
    setCustomRange((prev) => {
      if (prev === nextRange) return prev;
      if (
        prev &&
        nextRange &&
        prev.startDate === nextRange.startDate &&
        prev.endDate === nextRange.endDate
      ) {
        return prev;
      }
      return nextRange;
    });
  }, [searchString]);

  const [healthMap, setHealthMap] = useState<Record<number, HealthStatus>>({});
  const [summaryMap, setSummaryMap] = useState<Record<number, SummaryData | undefined>>({});
  const [sort, setSort] = useState<SortState | null>(null);

  const handleHealthChange = useCallback((id: number, status: HealthStatus) => {
    setHealthMap((prev) => (prev[id] === status ? prev : { ...prev, [id]: status }));
  }, []);

  const handleSummaryChange = useCallback(
    (id: number, summary: SummaryData | undefined) => {
      setSummaryMap((prev) => (prev[id] === summary ? prev : { ...prev, [id]: summary }));
    },
    [],
  );

  const toggleSort = useCallback((key: SortKey) => {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: "desc" };
      return { key, dir: prev.dir === "desc" ? "asc" : "desc" };
    });
  }, []);

  const filteredClients = useMemo(() => {
    if (!clients) return clients;
    const q = search.trim().toLowerCase();
    const filtered = clients.filter((c) => {
      if (q) {
        const matches =
          c.name.toLowerCase().includes(q) || c.domain.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (setupOnly) {
        const status = healthMap[c.id];
        if (status !== "not-connected" && status !== "issues") return false;
      }
      return true;
    });

    if (!sort) return filtered;

    // Stable sort: clients with no data (not configured, missing summary, or
    // metric = 0) always go to the bottom, regardless of direction.
    const decorated = filtered.map((c, i) => ({
      c,
      i,
      v: getMetricValue(sort.key, summaryMap[c.id]),
    }));
    decorated.sort((a, b) => {
      if (a.v === null && b.v === null) return a.i - b.i;
      if (a.v === null) return 1;
      if (b.v === null) return -1;
      const diff = sort.dir === "asc" ? a.v - b.v : b.v - a.v;
      return diff !== 0 ? diff : a.i - b.i;
    });
    return decorated.map((d) => d.c);
  }, [clients, search, setupOnly, healthMap, sort, summaryMap]);

  return (
    <AppLayout>
      <div className="p-6 max-w-[1400px] mx-auto">
        <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
          <div>
            <h1 className="text-xl font-semibold bg-gradient-to-r from-foreground to-foreground/70 bg-clip-text text-transparent">
              Clients
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {clients
                ? filteredClients && filteredClients.length !== clients.length
                  ? `${filteredClients.length} of ${clients.length} client${clients.length !== 1 ? "s" : ""}`
                  : `${clients.length} client${clients.length !== 1 ? "s" : ""}`
                : "Manage your client accounts"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={period}
              onValueChange={(v) => {
                const next = v as Period;
                setPeriod(next);
                if (next === "custom") setCustomPickerOpen(true);
              }}
            >
              <SelectTrigger className="w-[160px]" data-testid="select-period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIOD_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {period === "custom" && (
              <Popover open={customPickerOpen} onOpenChange={setCustomPickerOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 font-normal"
                    data-testid="button-custom-range"
                  >
                    <CalendarIcon className="w-4 h-4" />
                    {customRange
                      ? `${customRange.startDate} - ${customRange.endDate}`
                      : "Pick dates"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="end">
                  <Calendar
                    mode="range"
                    numberOfMonths={2}
                    defaultMonth={
                      customRange
                        ? new Date(customRange.startDate + "T00:00:00")
                        : (() => {
                            const d = new Date();
                            d.setMonth(d.getMonth() - 1);
                            return d;
                          })()
                    }
                    selected={
                      customRange
                        ? {
                            from: new Date(customRange.startDate + "T00:00:00"),
                            to: new Date(customRange.endDate + "T00:00:00"),
                          }
                        : undefined
                    }
                    onSelect={(range: DateRange | undefined) => {
                      if (range?.from && range?.to) {
                        const s = ymd(
                          new Date(
                            Date.UTC(
                              range.from.getFullYear(),
                              range.from.getMonth(),
                              range.from.getDate(),
                            ),
                          ),
                        );
                        const e = ymd(
                          new Date(
                            Date.UTC(
                              range.to.getFullYear(),
                              range.to.getMonth(),
                              range.to.getDate(),
                            ),
                          ),
                        );
                        setCustomRange({ startDate: s, endDate: e });
                        setCustomPickerOpen(false);
                      }
                    }}
                    disabled={{ after: new Date() }}
                  />
                </PopoverContent>
              </Popover>
            )}
            {isOwner && (
              <Link href="/clients/new">
                <Button
                  size="sm"
                  className="gap-2 bg-gradient-to-r from-primary to-primary/85 hover:from-primary hover:to-primary shadow-sm"
                  data-testid="button-add-client"
                >
                  <Plus className="w-4 h-4" />
                  Add client
                </Button>
              </Link>
            )}
          </div>
        </div>

        {isLoading && (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-card border border-border rounded-lg px-4 py-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10 rounded-md" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="bg-destructive/8 border border-destructive/20 rounded-lg p-4 text-sm text-destructive">
            Failed to load clients. Please refresh.
          </div>
        )}

        {clients && clients.length === 0 && (
          <div className="text-center py-16 border border-dashed border-border rounded-lg">
            <div className="w-12 h-12 bg-muted rounded-full flex items-center justify-center mx-auto mb-4">
              <Globe className="w-5 h-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">No clients yet</p>
            <p className="text-xs text-muted-foreground mb-4">
              {isOwner
                ? "Add your first client to start tracking analytics."
                : "No clients have been assigned to your account yet."}
            </p>
            {isOwner && (
              <Link href="/clients/new">
                <Button size="sm" variant="outline" data-testid="button-add-first-client">
                  Add your first client
                </Button>
              </Link>
            )}
          </div>
        )}

        {clients && clients.length > 0 && (
          <>
            <div className="flex items-center gap-3 mb-3 flex-wrap">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or domain"
                  className="pl-9"
                  data-testid="input-search-clients"
                />
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="setup-only"
                  checked={setupOnly}
                  onCheckedChange={setSetupOnly}
                  data-testid="switch-setup-only"
                />
                <Label
                  htmlFor="setup-only"
                  className="text-sm text-muted-foreground cursor-pointer"
                >
                  Show only setup-needed
                </Label>
              </div>
            </div>

            {filteredClients && filteredClients.length === 0 ? (
              <div
                className="text-center py-12 border border-dashed border-border rounded-lg"
                data-testid="empty-filtered-clients"
              >
                <p className="text-sm font-medium text-foreground mb-1">
                  No clients match
                </p>
                <p className="text-xs text-muted-foreground">
                  Try a different search or turn off the filter.
                </p>
              </div>
            ) : (
              <>
                <div
                  className="hidden lg:grid grid-cols-[auto_minmax(180px,1.6fr)_repeat(6,minmax(76px,1fr))] gap-x-4 px-4 pb-2 items-end"
                  role="row"
                >
                  <div className="w-10" aria-hidden />
                  <div aria-hidden />
                  {SORT_COLUMNS.map((col) => (
                    <div key={col.key} className="flex justify-end">
                      <SortHeader col={col} sort={sort} onToggle={toggleSort} />
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  {filteredClients!.map((client) => (
                    <ClientRow
                      key={client.id}
                      client={client}
                      period={period}
                      customRange={customRange}
                      onHealthChange={handleHealthChange}
                      onSummaryChange={handleSummaryChange}
                    />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
