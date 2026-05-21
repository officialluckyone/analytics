import { useParams, Link } from "wouter";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  useGetClient,
  useUpdateClient,
  useGetClientGa4Events,
  getGetClientQueryKey,
  getGetClientGa4EventsQueryKey,
  getListClientsQueryKey,
} from "@workspace/api-client-react";
import { queryClient } from "@/lib/queryClient";
import { ClientLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ArrowLeft, Upload, X, Plus, Check, ChevronDown } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useUpload } from "@workspace/object-storage-web";
import { COUNTRIES } from "@/lib/countries";
import { CURRENCY_OPTIONS } from "@/lib/currency";

type EventCategory = "webform" | "phone" | "ignore";

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  domain: z.string().min(1, "Domain is required"),
  currency: z.string().min(1, "Currency is required"),
  gtmId: z.string().optional(),
  metaPixelId: z.string().optional(),
  ga4PropertyId: z.string().optional(),
  ga4MeasurementId: z.string().optional(),
  googleAdsCustomerId: z.string().optional(),
  metaAdsAccountId: z.string().optional(),
  trackGoogleAds: z.boolean().default(true),
  trackMetaAds: z.boolean().default(true),
  metaAccessToken: z.string().optional(),
  googleSheetId: z.string().optional(),
  allowedCountries: z.array(z.string()).default([]),
  selfReferralDomains: z.array(z.string()).default([]),
  conversionEventMap: z.record(z.string(), z.enum(["webform", "phone", "ignore"])).default({}),
});

type FormValues = z.infer<typeof schema>;

// ─── Inline subcomponents ─────────────────────────────────────────────────────

function CountryMultiSelect({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
    );
  }, [query]);

  const selectedSet = new Set(value);

  function toggle(code: string) {
    if (selectedSet.has(code)) onChange(value.filter((c) => c !== code));
    else onChange([...value, code]);
  }

  function remove(code: string) {
    onChange(value.filter((c) => c !== code));
  }

  const selectedNames = value
    .map((code) => COUNTRIES.find((c) => c.code === code))
    .filter((c): c is { code: string; name: string } => !!c);

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm hover:bg-accent/30"
            data-testid="country-select-trigger"
          >
            <span className="text-muted-foreground">
              {value.length === 0
                ? "All countries (no filter)"
                : `${value.length} ${value.length === 1 ? "country" : "countries"} selected`}
            </span>
            <ChevronDown className="h-4 w-4 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <div className="border-b border-border p-2">
            <Input
              autoFocus
              placeholder="Search countries…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="country-search-input"
              className="h-8 text-sm"
            />
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                No countries match "{query}"
              </p>
            ) : (
              filtered.map((c) => {
                const isSelected = selectedSet.has(c.code);
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => toggle(c.code)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent"
                    data-testid={`country-option-${c.code}`}
                  >
                    <span className="flex-1 truncate">
                      <span className="font-mono text-xs text-muted-foreground mr-2">{c.code}</span>
                      {c.name}
                    </span>
                    {isSelected && <Check className="h-4 w-4 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </PopoverContent>
      </Popover>

      {selectedNames.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="country-selected-list">
          {selectedNames.map((c) => (
            <span
              key={c.code}
              className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs"
            >
              <span className="font-mono opacity-60">{c.code}</span>
              {c.name}
              <button
                type="button"
                onClick={() => remove(c.code)}
                className="ml-0.5 text-muted-foreground hover:text-destructive"
                aria-label={`Remove ${c.name}`}
                data-testid={`country-remove-${c.code}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function DomainListEditor({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function add() {
    const v = draft.trim().toLowerCase();
    if (!v) return;
    if (value.includes(v)) {
      setDraft("");
      return;
    }
    onChange([...value, v]);
    setDraft("");
  }

  function remove(domain: string) {
    onChange(value.filter((d) => d !== domain));
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          placeholder="staging.example.com or *.replit.dev"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          data-testid="self-referral-input"
        />
        <Button type="button" variant="outline" onClick={add} data-testid="self-referral-add">
          <Plus className="h-4 w-4" />
          Add
        </Button>
      </div>
      {value.length > 0 ? (
        <ul className="space-y-1" data-testid="self-referral-list">
          {value.map((d) => (
            <li
              key={d}
              className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-3 py-1.5 text-sm"
            >
              <span className="font-mono text-xs">{d}</span>
              <button
                type="button"
                onClick={() => remove(d)}
                className="text-muted-foreground hover:text-destructive"
                aria-label={`Remove ${d}`}
                data-testid={`self-referral-remove-${d}`}
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          No self-referral domains. Add one above to exclude that source from the Referral channel.
        </p>
      )}
    </div>
  );
}

// Events whose name suggests a phone call (case-insensitive contains
// "phone_call" / "phone call") default to the Phone category in the UI so the
// dropdown reflects how the backend categorises them. The user can still
// override and that override is persisted explicitly.
function looksLikePhoneCall(eventName: string): boolean {
  const n = eventName.toLowerCase();
  return n.includes("phone_call") || n.includes("phone call");
}

function inferredDefaultCategory(eventName: string): EventCategory {
  return looksLikePhoneCall(eventName) ? "phone" : "webform";
}

function ConversionEventsEditor({
  clientId,
  value,
  onChange,
}: {
  clientId: number;
  value: Record<string, EventCategory>;
  onChange: (next: Record<string, EventCategory>) => void;
}) {
  const { data, isLoading, isError, error } = useGetClientGa4Events(clientId, {
    query: {
      enabled: !!clientId,
      retry: false,
      queryKey: getGetClientGa4EventsQueryKey(clientId),
    },
  });

  // Merge fetched events with any keys already in the saved mapping so users
  // can re-classify previously-mapped events even if they no longer appear in
  // GA4. Also synthesise a `phone_call_click` row so users can see/override
  // the built-in phone-call default even if GA4 hasn't returned it yet.
  const events = useMemo(() => {
    const set = new Set<string>([
      ...(data?.events ?? []),
      ...Object.keys(value),
      "phone_call_click",
    ]);
    return Array.from(set).sort();
  }, [data?.events, value]);

  function setCategory(eventName: string, category: EventCategory | "default") {
    const next = { ...value };
    if (category === "default") delete next[eventName];
    else next[eventName] = category;
    onChange(next);
  }

  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }

  if (isError) {
    const msg = error instanceof Error ? error.message : "Could not load GA4 events.";
    return (
      <p className="text-xs text-muted-foreground" data-testid="ga4-events-error">
        Could not load GA4 events: {msg}
      </p>
    );
  }

  if (events.length === 0) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="ga4-events-empty">
        No conversion events found in GA4 yet — connect GA4 (set a Property ID) to see events here.
      </p>
    );
  }

  return (
    <div className="space-y-2" data-testid="ga4-events-list">
      <div className="flex items-center gap-3 px-3 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        <span className="flex-1">Event name</span>
        <span className="w-16 text-center">Webform</span>
        <span className="w-14 text-center">Phone</span>
      </div>
      {events.map((eventName) => {
        // Each event maps to a single EventCategory. If no explicit override
        // is saved (override === undefined) we display the backend's inferred
        // default (phone_call_* → Phone, everything else → Webform) without
        // writing anything to the form — so just opening the page does not
        // dirty the form. Ticking either checkbox writes an explicit value;
        // unticking the currently-ticked checkbox writes "ignore" so the user
        // can deliberately exclude an event from both totals.
        const override = value[eventName];
        const current: EventCategory = override ?? inferredDefaultCategory(eventName);
        const isWebform = current === "webform";
        const isPhone = current === "phone";
        const isUntouched = override === undefined;
        return (
          <div
            key={eventName}
            className="flex items-center gap-3 rounded-md border border-border bg-muted/30 px-3 py-2"
          >
            <div className="flex-1 min-w-0">
              <span className="block truncate font-mono text-xs" title={eventName}>
                {eventName}
              </span>
              {isUntouched && (
                <span className="text-[10px] text-muted-foreground">
                  Default — counts as {isPhone ? "Phone" : "Webform"}
                </span>
              )}
            </div>
            <div className="w-16 flex justify-center">
              <Checkbox
                checked={isWebform}
                onCheckedChange={(checked) =>
                  setCategory(eventName, checked ? "webform" : "ignore")
                }
                data-testid={`event-webform-${eventName}`}
                aria-label={`Mark ${eventName} as webform lead`}
              />
            </div>
            <div className="w-14 flex justify-center">
              <Checkbox
                checked={isPhone}
                onCheckedChange={(checked) =>
                  setCategory(eventName, checked ? "phone" : "ignore")
                }
                data-testid={`event-phone-${eventName}`}
                aria-label={`Mark ${eventName} as phone call`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ClientSettings() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const { toast } = useToast();

  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  // Tracks the last persisted (or freshly loaded) logoUrl so we can detect
  // logo-only edits — the file upload/remove flow lives outside react-hook-form
  // and would otherwise leave formState.isDirty false, disabling Save.
  const [savedLogoUrl, setSavedLogoUrl] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: client, isLoading } = useGetClient(clientId, {
    query: { enabled: !!clientId, queryKey: getGetClientQueryKey(clientId) },
  });

  const updateClient = useUpdateClient();

  const { uploadFile, isUploading } = useUpload({
    basePath: "/api/storage",
    onSuccess: (response) => {
      const servedUrl = `/api/storage${response.objectPath}`;
      setLogoUrl(servedUrl);
    },
    onError: () => {
      toast({ title: "Upload failed", description: "Could not upload logo. Please try again.", variant: "destructive" });
    },
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      domain: "",
      currency: "AUD",
      gtmId: "",
      metaPixelId: "",
      ga4PropertyId: "",
      ga4MeasurementId: "",
      googleAdsCustomerId: "",
      metaAdsAccountId: "",
      trackGoogleAds: true,
      trackMetaAds: true,
      metaAccessToken: "",
      googleSheetId: "",
      allowedCountries: [],
      selfReferralDomains: [],
      conversionEventMap: {},
    },
  });

  useEffect(() => {
    if (client) {
      form.reset({
        name: client.name,
        domain: client.domain,
        currency: client.currency ?? "AUD",
        gtmId: client.gtmId ?? "",
        metaPixelId: client.metaPixelId ?? "",
        ga4PropertyId: client.credentials?.ga4PropertyId ?? "",
        ga4MeasurementId: client.credentials?.ga4MeasurementId ?? "",
        googleAdsCustomerId: client.credentials?.googleAdsCustomerId ?? "",
        metaAdsAccountId: client.credentials?.metaAdsAccountId ?? "",
        trackGoogleAds: client.credentials?.trackGoogleAds ?? true,
        trackMetaAds: client.credentials?.trackMetaAds ?? true,
        metaAccessToken: "",
        googleSheetId: client.credentials?.googleSheetId ?? "",
        allowedCountries: client.credentials?.allowedCountries ?? [],
        selfReferralDomains: client.credentials?.selfReferralDomains ?? [],
        conversionEventMap:
          (client.credentials?.conversionEventMap as Record<string, EventCategory> | undefined) ?? {},
      });
      setLogoUrl(client.logoUrl ?? null);
      setSavedLogoUrl(client.logoUrl ?? null);
    }
  }, [client, form]);

  const logoDirty = (logoUrl ?? null) !== (savedLogoUrl ?? null);

  function onSubmit(values: FormValues) {
    const newToken = values.metaAccessToken?.trim();
    updateClient.mutate(
      {
        id: clientId,
        data: {
          name: values.name,
          domain: values.domain,
          currency: values.currency,
          gtmId: values.gtmId || null,
          metaPixelId: values.metaPixelId || null,
          logoUrl: logoUrl || null,
          credentials: {
            ga4PropertyId: values.ga4PropertyId || null,
            ga4MeasurementId: values.ga4MeasurementId || null,
            googleAdsCustomerId: values.googleAdsCustomerId || null,
            metaAdsAccountId: values.metaAdsAccountId || null,
            trackGoogleAds: values.trackGoogleAds,
            trackMetaAds: values.trackMetaAds,
            ...(newToken ? { metaAccessToken: newToken } : {}),
            googleSheetId: values.googleSheetId || null,
            allowedCountries: values.allowedCountries,
            selfReferralDomains: values.selfReferralDomains,
            conversionEventMap: values.conversionEventMap,
          },
        },
      },
      {
        onSuccess: (saved) => {
          // Reset the form with the values the server actually returned so the
          // form's "dirty" state clears (re-disabling Save) and any normalised
          // fields (currency, conversionEventMap, etc.) are reflected
          // immediately without depending on a refetch race.
          const savedCreds = (saved as { credentials?: Record<string, unknown> | null })?.credentials ?? null;
          form.reset({
            name: saved.name,
            domain: saved.domain,
            currency: saved.currency ?? values.currency,
            gtmId: saved.gtmId ?? "",
            metaPixelId: saved.metaPixelId ?? "",
            ga4PropertyId: (savedCreds?.ga4PropertyId as string | null | undefined) ?? "",
            ga4MeasurementId: (savedCreds?.ga4MeasurementId as string | null | undefined) ?? "",
            googleAdsCustomerId: (savedCreds?.googleAdsCustomerId as string | null | undefined) ?? "",
            metaAdsAccountId: (savedCreds?.metaAdsAccountId as string | null | undefined) ?? "",
            trackGoogleAds: (savedCreds?.trackGoogleAds as boolean | undefined) ?? values.trackGoogleAds,
            trackMetaAds: (savedCreds?.trackMetaAds as boolean | undefined) ?? values.trackMetaAds,
            metaAccessToken: "",
            googleSheetId: (savedCreds?.googleSheetId as string | null | undefined) ?? "",
            allowedCountries:
              (savedCreds?.allowedCountries as string[] | undefined) ?? values.allowedCountries,
            selfReferralDomains:
              (savedCreds?.selfReferralDomains as string[] | undefined) ?? values.selfReferralDomains,
            conversionEventMap:
              (savedCreds?.conversionEventMap as Record<string, EventCategory> | undefined) ??
              values.conversionEventMap,
          });
          if (saved.logoUrl !== undefined) {
            setLogoUrl(saved.logoUrl ?? null);
            setSavedLogoUrl(saved.logoUrl ?? null);
          } else {
            // Mutation didn't return logoUrl explicitly — assume the value we
            // submitted is now the persisted one so the Save button disables.
            setSavedLogoUrl(logoUrl);
          }

          queryClient.invalidateQueries({ queryKey: getGetClientQueryKey(clientId) });
          queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
          // Settings (allowed countries, self-referral domains, conversion event
          // map, currency, etc.) change what the analytics endpoints return.
          // Drop every cached query for this client so the dashboard refetches
          // with the new filters instead of showing a stale 60s-cached payload.
          queryClient.invalidateQueries({
            predicate: (query) => {
              const key = query.queryKey;
              if (!Array.isArray(key) || typeof key[0] !== "string") return false;
              return key[0].startsWith(`/api/clients/${clientId}/`);
            },
          });
          toast({
            title: "Saved",
            description: `Client settings have been updated${saved.currency ? ` (${saved.currency})` : ""}.`,
          });
        },
        onError: (err: unknown) => {
          const message =
            err instanceof Error
              ? err.message
              : typeof err === "object" && err && "message" in err
                ? String((err as { message: unknown }).message)
                : "Failed to save settings.";
          toast({ title: "Couldn’t save", description: message, variant: "destructive" });
        },
      }
    );
  }

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (logoUrl) {
      setPendingFile(file);
      return;
    }
    await uploadFile(file);
  }

  async function confirmReplacement() {
    if (!pendingFile) return;
    const file = pendingFile;
    setPendingFile(null);
    await uploadFile(file);
  }

  function cancelReplacement() {
    setPendingFile(null);
  }

  function handleRemoveLogo() {
    setLogoUrl(null);
    setPendingFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <ClientLayout>
      <div className="p-6 max-w-[1400px] mx-auto min-h-full flex flex-col">
        <div className="mb-6">
          <Link href={`/clients/${clientId}`}>
            <button className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4" data-testid="link-back">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to dashboard
            </button>
          </Link>
          {isLoading ? (
            <Skeleton className="h-6 w-48" />
          ) : (
            <>
              <h1 className="text-xl font-semibold text-foreground">{client?.name}</h1>
              <p className="text-sm text-muted-foreground mt-0.5">Client settings &amp; platform credentials</p>
            </>
          )}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Skeleton className="h-96 w-full rounded-lg" />
            <Skeleton className="h-96 w-full rounded-lg" />
            <Skeleton className="h-96 w-full rounded-lg" />
          </div>
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 flex flex-col gap-5">
            {/*
              3-column layout on lg+ screens (≥1024 px), stacks to a single
              column on tablet/mobile. Each column is its own vertical stack of
              cards so the columns can grow independently without forcing the
              tallest one to dictate row height.
                • Column 1 — Basic info (identity, currency, logo) + Data Filters
                • Column 2 — Google Analytics (GA4, GTM, Events)
                • Column 3 — Google Sheets webforms, Google Ads, Meta Ads + Pixel
            */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">

            {/* ─── Column 1: Basic info ─────────────────────────────────── */}
            <div className="space-y-5">
            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground">Basic info</h2>
              <div className="space-y-1.5">
                <Label htmlFor="name">Client name *</Label>
                <Input id="name" data-testid="input-name" {...form.register("name")} />
                {form.formState.errors.name && (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="domain">Domain *</Label>
                <Input id="domain" placeholder="example.com.au" data-testid="input-domain" {...form.register("domain")} />
                {form.formState.errors.domain && (
                  <p className="text-xs text-destructive">{form.formState.errors.domain.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="currency">Currency</Label>
                <p className="text-xs text-muted-foreground">Used to format Ad spend, CPC, CPL and other monetary values on this client's dashboards.</p>
                <Controller
                  control={form.control}
                  name="currency"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger data-testid="select-currency">
                        <SelectValue placeholder="Select currency" />
                      </SelectTrigger>
                      <SelectContent>
                        {CURRENCY_OPTIONS.map((c) => (
                          <SelectItem key={c.code} value={c.code} data-testid={`currency-option-${c.code}`}>
                            {c.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Company Logo</Label>
                <p className="text-xs text-muted-foreground">Uploaded logo will appear in PDF report headers.</p>
                {logoUrl ? (
                  <>
                    <div className="flex items-center gap-3 p-3 border border-border rounded-md bg-muted/30">
                      <img
                        src={logoUrl}
                        alt="Company logo preview"
                        className="h-10 max-w-[120px] object-contain rounded"
                        data-testid="logo-preview"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-muted-foreground truncate">Logo uploaded</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="shrink-0 text-xs text-muted-foreground hover:text-foreground transition-colors underline underline-offset-2"
                        data-testid="button-replace-logo"
                        disabled={isUploading}
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="shrink-0 text-muted-foreground hover:text-destructive transition-colors"
                        data-testid="button-remove-logo"
                        aria-label="Remove logo"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {pendingFile && (
                      <div className="flex items-center gap-3 p-3 border border-amber-200 rounded-md bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40" data-testid="logo-replace-warning">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-amber-800 dark:text-amber-300">Replace current logo?</p>
                          <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5 truncate">
                            "{pendingFile.name}" will replace your existing logo.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={cancelReplacement}
                            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                            data-testid="button-cancel-replace-logo"
                          >
                            Cancel
                          </button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={confirmReplacement}
                            disabled={isUploading}
                            data-testid="button-confirm-replace-logo"
                            className="text-xs h-7 px-3"
                          >
                            {isUploading ? "Uploading…" : "Replace"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div
                    className="flex items-center justify-center border-2 border-dashed border-border rounded-md p-5 cursor-pointer hover:border-primary/50 transition-colors"
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="logo-upload-area"
                  >
                    {isUploading ? (
                      <div className="flex flex-col items-center gap-1.5 text-muted-foreground">
                        <div className="w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                        <span className="text-xs">Uploading…</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-muted-foreground">
                        <Upload className="w-5 h-5" />
                        <span className="text-xs">Click to upload logo</span>
                        <span className="text-xs opacity-60">PNG, JPG or SVG · max 5 MB</span>
                      </div>
                    )}
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/jpg,image/svg+xml,image/webp"
                  className="hidden"
                  data-testid="input-logo-file"
                  onChange={handleLogoFileChange}
                  disabled={isUploading}
                />
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Data Filters</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Restrict the GA4 data shown for this client. Filters apply on the next data fetch.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label>Allowed countries</Label>
                <p className="text-xs text-muted-foreground">
                  Only count sessions, users and conversions from these countries. Leave empty to allow all.
                </p>
                <Controller
                  control={form.control}
                  name="allowedCountries"
                  render={({ field }) => (
                    <CountryMultiSelect value={field.value ?? []} onChange={field.onChange} />
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Self-referral domains</Label>
                <p className="text-xs text-muted-foreground">
                  Sessions coming from these sources roll into Direct instead of appearing in the Referral channel.
                  Use a leading <code>*.</code> for wildcards (e.g. <code>*.replit.dev</code>).
                </p>
                <Controller
                  control={form.control}
                  name="selfReferralDomains"
                  render={({ field }) => (
                    <DomainListEditor value={field.value ?? []} onChange={field.onChange} />
                  )}
                />
              </div>
            </div>
            </div>
            {/* ─── End column 1 ─────────────────────────────────────────── */}

            {/* ─── Column 2: Google Analytics ───────────────────────────── */}
            <div className="space-y-5">
            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Google Analytics 4</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Requires Google account connected in Settings.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ga4PropertyId">GA4 Property ID</Label>
                <Input id="ga4PropertyId" placeholder="123456789" data-testid="input-ga4-property-id" {...form.register("ga4PropertyId")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ga4MeasurementId">GA4 Measurement ID</Label>
                <Input id="ga4MeasurementId" placeholder="G-XXXXXXXXXX" data-testid="input-ga4-measurement-id" {...form.register("ga4MeasurementId")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gtmId">GTM Container ID</Label>
                <Input id="gtmId" placeholder="GTM-XXXXXXX" data-testid="input-gtm-id" {...form.register("gtmId")} />
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Events</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Tick which GA4 events count as a webform lead or a phone call. Untick both
                  to exclude the event entirely. Untouched events use the built-in default
                  (<code>phone_call_click</code> → Phone, everything else → Webform).
                </p>
              </div>
              <Controller
                control={form.control}
                name="conversionEventMap"
                render={({ field }) => (
                  <ConversionEventsEditor
                    clientId={clientId}
                    value={(field.value ?? {}) as Record<string, EventCategory>}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>

            </div>
            {/* ─── End column 2 ─────────────────────────────────────────── */}

            {/* ─── Column 3: Sheets + Paid Ads ──────────────────────────── */}
            <div className="space-y-5">
            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Google Sheets (Webforms)</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Requires Google account connected in Settings.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="googleSheetId">Sheet ID</Label>
                <Input id="googleSheetId" placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms" data-testid="input-google-sheet-id" {...form.register("googleSheetId")} />
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Google Ads</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">Turn off if this client doesn't run Google Ads.</p>
                </div>
                <Controller
                  control={form.control}
                  name="trackGoogleAds"
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      data-testid="switch-track-google-ads"
                      aria-label="Track Google Ads for this client"
                    />
                  )}
                />
              </div>
              {form.watch("trackGoogleAds") ? (
                <div className="space-y-1.5">
                  <Label htmlFor="googleAdsCustomerId">Customer ID</Label>
                  <Input id="googleAdsCustomerId" placeholder="123-456-7890" data-testid="input-google-ads-customer-id" {...form.register("googleAdsCustomerId")} />
                  <p className="text-xs text-muted-foreground">Requires Google account connected in Settings.</p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground italic">Not tracked — Google Ads data will be skipped for this client.</p>
              )}
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Meta Ads</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">Turn off if this client doesn't run Meta Ads.</p>
                </div>
                <Controller
                  control={form.control}
                  name="trackMetaAds"
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      data-testid="switch-track-meta-ads"
                      aria-label="Track Meta Ads for this client"
                    />
                  )}
                />
              </div>
              {form.watch("trackMetaAds") ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="metaAdsAccountId">Ad Account ID</Label>
                    <Input id="metaAdsAccountId" placeholder="act_1234567890" data-testid="input-meta-ads-account-id" {...form.register("metaAdsAccountId")} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="metaAccessToken">System User Access Token</Label>
                    <Input
                      id="metaAccessToken"
                      type="password"
                      placeholder="Leave blank to keep existing token"
                      data-testid="input-meta-access-token"
                      {...form.register("metaAccessToken")}
                    />
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground italic">Not tracked — Meta Ads data will be skipped for this client.</p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="metaPixelId">Meta Pixel ID</Label>
                <Input id="metaPixelId" placeholder="1234567890" data-testid="input-meta-pixel-id" {...form.register("metaPixelId")} />
              </div>
            </div>
            </div>
            {/* ─── End column 3 ─────────────────────────────────────────── */}

            </div>
            {/* ─── End 3-column grid ────────────────────────────────────── */}

            {/*
              Sticky save bar so the user never has to scroll to find Save on a
              tall form. Pinned to the bottom of the scrollable settings panel
              with a translucent background and top border for separation.
              Lives outside the 3-column grid so it spans the full width.
            */}
            <div
              className="sticky bottom-0 -mx-6 mt-auto flex items-center justify-between gap-3 border-t border-border bg-background/95 px-6 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80"
              data-testid="settings-save-bar"
            >
              <p className="text-xs text-muted-foreground">
                {form.formState.isDirty
                  ? "You have unsaved changes."
                  : "All changes saved."}
              </p>
              <div className="flex gap-2">
                <Link href={`/clients/${clientId}`}>
                  <Button type="button" variant="outline" size="sm" data-testid="button-cancel">
                    Back to dashboard
                  </Button>
                </Link>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    (!form.formState.isDirty && !logoDirty) ||
                    updateClient.isPending ||
                    isUploading
                  }
                  data-testid="button-save"
                >
                  {updateClient.isPending ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>
    </ClientLayout>
  );
}
