import { useState } from "react";
import { useParams, Link } from "wouter";
import {
  useGetClient,
  useGetClientSummary,
  useGetClientAnalytics,
  useGetClientGoogleAds,
  useGetClientMetaAds,
  useGetClientWebforms,
  getGetClientQueryKey,
  getGetClientSummaryQueryKey,
  getGetClientAnalyticsQueryKey,
  getGetClientGoogleAdsQueryKey,
  getGetClientMetaAdsQueryKey,
  getGetClientWebformsQueryKey,
} from "@workspace/api-client-react";
import type {
  GA4Data,
  GoogleAdsData,
  MetaAdsData,
  SheetsData,
  PlatformError,
  SummaryData,
} from "@workspace/api-client-react";
import { AppLayout } from "@/components/layout";
import { PeriodSelector } from "@/components/period-selector";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Settings, AlertTriangle, RefreshCw, ExternalLink } from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Legend,
} from "recharts";
import { getDefaultPeriod, getPeriodParams, type PeriodState } from "@/lib/period";
import { queryClient as qc } from "@/lib/queryClient";

function isPlatformError(d: unknown): d is PlatformError {
  return typeof d === "object" && d !== null && "error" in d && (d as PlatformError).error === true;
}

function fmt$(n: number) {
  return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPct(n: number) {
  return n.toFixed(2) + "%";
}

function fmtNum(n: number) {
  return n.toLocaleString("en-AU");
}

function MetricCard({ label, value, sub, loading }: { label: string; value: string; sub?: string; loading?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-lg p-4" data-testid={`metric-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">{label}</p>
      {loading ? (
        <Skeleton className="h-7 w-24 mb-1" />
      ) : (
        <p className="text-2xl font-bold text-foreground leading-tight">{value}</p>
      )}
      {sub && !loading && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

function PlatformErrorCard({ data, onRetry }: { data: PlatformError; onRetry?: () => void }) {
  const isNotConfigured = data.message.toLowerCase().includes("not configured") || data.message.toLowerCase().includes("no credentials");
  return (
    <div className="bg-muted border border-border rounded-lg p-4 flex items-start gap-3">
      <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground">{data.platform}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{data.message}</p>
      </div>
      {onRetry && !isNotConfigured && (
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onRetry} data-testid="button-retry">
          <RefreshCw className="w-3 h-3 mr-1" />Retry
        </Button>
      )}
    </div>
  );
}

function SummaryStrip({ summary, loading }: { summary?: SummaryData; loading: boolean }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
      <MetricCard label="Traffic" value={loading ? "—" : fmtNum(summary?.totalTraffic ?? 0)} sub="GA4 sessions" loading={loading} />
      <MetricCard label="Conversions" value={loading ? "—" : fmtNum(summary?.totalConversions ?? 0)} loading={loading} />
      <MetricCard label="Conv. Rate" value={loading ? "—" : fmtPct(summary?.conversionRate ?? 0)} loading={loading} />
      <MetricCard label="Ad Spend" value={loading ? "—" : fmt$(summary?.totalAdSpend ?? 0)} sub="Google + Meta" loading={loading} />
      <MetricCard
        label="Cost / Lead"
        value={loading ? "—" : summary?.costPerLead ? fmt$(summary.costPerLead) : "—"}
        loading={loading}
      />
    </div>
  );
}

function GA4Section({ clientId, params, refresh }: { clientId: number; params: ReturnType<typeof getPeriodParams>; refresh: string | undefined }) {
  const { data, isLoading, refetch } = useGetClientAnalytics(clientId, { ...params, ...(refresh ? { refresh: "true" as const } : {}) }, {
    query: { enabled: !!clientId, queryKey: getGetClientAnalyticsQueryKey(clientId, params) },
  });

  const chartData = !data || isPlatformError(data) ? [] : (data as GA4Data).conversionsByEvent.map((e) => ({
    name: e.label,
    count: e.count,
  }));

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Google Analytics 4</h2>
          {data && !isPlatformError(data) && (data as GA4Data).cached && (
            <Badge variant="secondary" className="text-xs mt-1">Cached</Badge>
          )}
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => refetch()} data-testid="button-refresh-ga4">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1,2,3,4].map(i => <Skeleton key={i} className="h-14 rounded-md" />)}
          </div>
          <Skeleton className="h-40 rounded-md" />
        </div>
      )}

      {data && isPlatformError(data) && <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} />}

      {data && !isPlatformError(data) && (() => {
        const ga4 = data as GA4Data;
        return (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              <div className="bg-muted rounded-md p-3">
                <p className="text-xs text-muted-foreground">Sessions</p>
                <p className="text-lg font-bold text-foreground" data-testid="value-ga4-sessions">{fmtNum(ga4.sessions)}</p>
              </div>
              <div className="bg-muted rounded-md p-3">
                <p className="text-xs text-muted-foreground">Active Users</p>
                <p className="text-lg font-bold text-foreground">{fmtNum(ga4.activeUsers)}</p>
              </div>
              <div className="bg-muted rounded-md p-3">
                <p className="text-xs text-muted-foreground">Conversions</p>
                <p className="text-lg font-bold text-foreground">{fmtNum(ga4.conversions)}</p>
              </div>
              <div className="bg-muted rounded-md p-3">
                <p className="text-xs text-muted-foreground">Conv. Rate</p>
                <p className="text-lg font-bold text-foreground">{fmtPct(ga4.conversionRate)}</p>
              </div>
            </div>

            {chartData.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2 uppercase tracking-wide">Conversions by event</p>
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={chartData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="hsl(230, 60%, 40%)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </>
        );
      })()}
    </section>
  );
}

function GoogleAdsSection({ clientId, params, refresh }: { clientId: number; params: ReturnType<typeof getPeriodParams>; refresh: string | undefined }) {
  const { data, isLoading, refetch } = useGetClientGoogleAds(clientId, { ...params, ...(refresh ? { refresh: "true" as const } : {}) }, {
    query: { enabled: !!clientId, queryKey: getGetClientGoogleAdsQueryKey(clientId, params) },
  });

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Google Ads</h2>
          {data && !isPlatformError(data) && (data as GoogleAdsData).cached && (
            <Badge variant="secondary" className="text-xs mt-1">Cached</Badge>
          )}
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => refetch()} data-testid="button-refresh-google-ads">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[1,2,3,4,5,6].map(i => <Skeleton key={i} className="h-14 rounded-md" />)}
        </div>
      )}

      {data && isPlatformError(data) && <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} />}

      {data && !isPlatformError(data) && (() => {
        const ads = data as GoogleAdsData;
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { label: "Spend", value: fmt$(ads.spendUsd) },
              { label: "Clicks", value: fmtNum(ads.clicks) },
              { label: "Impressions", value: fmtNum(ads.impressions) },
              { label: "CPC", value: fmt$(ads.cpc) },
              { label: "CPM", value: fmt$(ads.cpm) },
              { label: "CTR", value: fmtPct(ads.ctr) },
            ].map(({ label, value }) => (
              <div key={label} className="bg-muted rounded-md p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-base font-bold text-foreground" data-testid={`value-gads-${label.toLowerCase()}`}>{value}</p>
              </div>
            ))}
          </div>
        );
      })()}
    </section>
  );
}

function MetaAdsSection({ clientId, params, refresh }: { clientId: number; params: ReturnType<typeof getPeriodParams>; refresh: string | undefined }) {
  const { data, isLoading, refetch } = useGetClientMetaAds(clientId, { ...params, ...(refresh ? { refresh: "true" as const } : {}) }, {
    query: { enabled: !!clientId, queryKey: getGetClientMetaAdsQueryKey(clientId, params) },
  });

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Meta Ads</h2>
          {data && !isPlatformError(data) && (data as MetaAdsData).cached && (
            <Badge variant="secondary" className="text-xs mt-1">Cached</Badge>
          )}
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => refetch()} data-testid="button-refresh-meta-ads">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[1,2,3,4,5,6].map(i => <Skeleton key={i} className="h-14 rounded-md" />)}
        </div>
      )}

      {data && isPlatformError(data) && <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} />}

      {data && !isPlatformError(data) && (() => {
        const meta = data as MetaAdsData;
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { label: "Spend", value: fmt$(meta.spendUsd) },
              { label: "Clicks", value: fmtNum(meta.clicks) },
              { label: "Impressions", value: fmtNum(meta.impressions) },
              { label: "Reach", value: fmtNum(meta.reach) },
              { label: "CPC", value: fmt$(meta.cpc) },
              { label: "CTR", value: fmtPct(meta.ctr) },
            ].map(({ label, value }) => (
              <div key={label} className="bg-muted rounded-md p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-base font-bold text-foreground" data-testid={`value-meta-${label.toLowerCase()}`}>{value}</p>
              </div>
            ))}
          </div>
        );
      })()}
    </section>
  );
}

function WebformsSection({ clientId, params, refresh }: { clientId: number; params: ReturnType<typeof getPeriodParams>; refresh: string | undefined }) {
  const { data, isLoading, refetch } = useGetClientWebforms(clientId, { ...params, ...(refresh ? { refresh: "true" as const } : {}) }, {
    query: { enabled: !!clientId, queryKey: getGetClientWebformsQueryKey(clientId, params) },
  });

  return (
    <section className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Webform Submissions</h2>
          {data && !isPlatformError(data) && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {(data as SheetsData).total} total
              {(data as SheetsData).cached && " · Cached"}
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => refetch()} data-testid="button-refresh-webforms">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {isLoading && (
        <div className="space-y-2">
          {[1,2,3].map(i => <Skeleton key={i} className="h-10 rounded-md" />)}
        </div>
      )}

      {data && isPlatformError(data) && <PlatformErrorCard data={data as PlatformError} onRetry={() => refetch()} />}

      {data && !isPlatformError(data) && (() => {
        const sheets = data as SheetsData;
        if (sheets.submissions.length === 0) {
          return (
            <div className="text-center py-8 text-sm text-muted-foreground">
              No webform submissions in this period.
            </div>
          );
        }
        return (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm" data-testid="table-webforms">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  {["Date", "Form", "Name", "Email", "Phone", "Notes"].map(h => (
                    <th key={h} className="text-left px-5 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sheets.submissions.map((row, i) => (
                  <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors" data-testid={`row-webform-${i}`}>
                    <td className="px-5 py-2.5 whitespace-nowrap text-xs text-muted-foreground">{row.date}</td>
                    <td className="px-5 py-2.5 whitespace-nowrap text-xs font-medium">{row.formName}</td>
                    <td className="px-5 py-2.5 whitespace-nowrap text-xs">{row.contactName}</td>
                    <td className="px-5 py-2.5 whitespace-nowrap text-xs">{row.email}</td>
                    <td className="px-5 py-2.5 whitespace-nowrap text-xs">{row.phone}</td>
                    <td className="px-5 py-2.5 text-xs text-muted-foreground max-w-[200px] truncate">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })()}
    </section>
  );
}

export default function ClientDashboard() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const [period, setPeriod] = useState<PeriodState>(getDefaultPeriod());
  const [refreshing, setRefreshing] = useState(false);
  const params = getPeriodParams(period);

  const { data: client, isLoading: clientLoading } = useGetClient(clientId, {
    query: { enabled: !!clientId, queryKey: getGetClientQueryKey(clientId) },
  });

  const { data: summary, isLoading: summaryLoading } = useGetClientSummary(clientId, params, {
    query: { enabled: !!clientId, queryKey: getGetClientSummaryQueryKey(clientId, params) },
  });

  function handleRefresh() {
    setRefreshing(true);
    Promise.all([
      qc.invalidateQueries({ queryKey: getGetClientSummaryQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientAnalyticsQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientGoogleAdsQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientMetaAdsQueryKey(clientId, params) }),
      qc.invalidateQueries({ queryKey: getGetClientWebformsQueryKey(clientId, params) }),
    ]).finally(() => setRefreshing(false));
  }

  return (
    <AppLayout>
      <div className="p-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div>
            {clientLoading ? (
              <>
                <Skeleton className="h-6 w-40 mb-1" />
                <Skeleton className="h-4 w-28" />
              </>
            ) : (
              <>
                <h1 className="text-xl font-semibold text-foreground" data-testid="text-client-name">
                  {client?.name}
                </h1>
                <a
                  href={`https://${client?.domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-muted-foreground hover:text-primary flex items-center gap-1 w-fit"
                  data-testid="link-client-domain"
                >
                  {client?.domain}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <PeriodSelector
              state={period}
              onChange={setPeriod}
              isRefreshing={refreshing}
              onRefresh={handleRefresh}
            />
            <Link href={`/clients/${clientId}/settings`}>
              <Button variant="outline" size="icon" className="h-8 w-8" data-testid="link-client-settings">
                <Settings className="w-3.5 h-3.5" />
              </Button>
            </Link>
          </div>
        </div>

        <SummaryStrip summary={summary as SummaryData | undefined} loading={summaryLoading} />

        <div className="space-y-4">
          <GA4Section clientId={clientId} params={params} refresh={undefined} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <GoogleAdsSection clientId={clientId} params={params} refresh={undefined} />
            <MetaAdsSection clientId={clientId} params={params} refresh={undefined} />
          </div>
          <WebformsSection clientId={clientId} params={params} refresh={undefined} />
        </div>
      </div>
    </AppLayout>
  );
}
