import { useParams, useLocation, Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useEffect, useRef, useState } from "react";
import {
  useGetClient,
  useUpdateClient,
  getGetClientQueryKey,
  getListClientsQueryKey,
} from "@workspace/api-client-react";
import { queryClient } from "@/lib/queryClient";
import { ClientLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Upload, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useUpload } from "@workspace/object-storage-web";

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  domain: z.string().min(1, "Domain is required"),
  gtmId: z.string().optional(),
  metaPixelId: z.string().optional(),
  ga4PropertyId: z.string().optional(),
  ga4MeasurementId: z.string().optional(),
  googleAdsCustomerId: z.string().optional(),
  metaAdsAccountId: z.string().optional(),
  metaAccessToken: z.string().optional(),
  googleSheetId: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

export default function ClientSettings() {
  const { id } = useParams<{ id: string }>();
  const clientId = parseInt(id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [logoUrl, setLogoUrl] = useState<string | null>(null);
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
      gtmId: "",
      metaPixelId: "",
      ga4PropertyId: "",
      ga4MeasurementId: "",
      googleAdsCustomerId: "",
      metaAdsAccountId: "",
      metaAccessToken: "",
      googleSheetId: "",
    },
  });

  useEffect(() => {
    if (client) {
      form.reset({
        name: client.name,
        domain: client.domain,
        gtmId: client.gtmId ?? "",
        metaPixelId: client.metaPixelId ?? "",
        ga4PropertyId: client.credentials?.ga4PropertyId ?? "",
        ga4MeasurementId: client.credentials?.ga4MeasurementId ?? "",
        googleAdsCustomerId: client.credentials?.googleAdsCustomerId ?? "",
        metaAdsAccountId: client.credentials?.metaAdsAccountId ?? "",
        metaAccessToken: "",
        googleSheetId: client.credentials?.googleSheetId ?? "",
      });
      setLogoUrl(client.logoUrl ?? null);
    }
  }, [client, form]);

  function onSubmit(values: FormValues) {
    const newToken = values.metaAccessToken?.trim();
    updateClient.mutate(
      {
        id: clientId,
        data: {
          name: values.name,
          domain: values.domain,
          gtmId: values.gtmId || null,
          metaPixelId: values.metaPixelId || null,
          logoUrl: logoUrl || null,
          credentials: {
            ga4PropertyId: values.ga4PropertyId || null,
            ga4MeasurementId: values.ga4MeasurementId || null,
            googleAdsCustomerId: values.googleAdsCustomerId || null,
            metaAdsAccountId: values.metaAdsAccountId || null,
            ...(newToken ? { metaAccessToken: newToken } : {}),
            googleSheetId: values.googleSheetId || null,
          },
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetClientQueryKey(clientId) });
          queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
          toast({ title: "Saved", description: "Client settings have been updated." });
          setLocation(`/clients/${clientId}`);
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to save settings.", variant: "destructive" });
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
      <div className="p-6 max-w-xl mx-auto">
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
          <div className="space-y-4">
            <Skeleton className="h-40 w-full rounded-lg" />
            <Skeleton className="h-52 w-full rounded-lg" />
            <Skeleton className="h-40 w-full rounded-lg" />
          </div>
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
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
                <Label htmlFor="gtmId">GTM Container ID</Label>
                <Input id="gtmId" placeholder="GTM-XXXXXXX" data-testid="input-gtm-id" {...form.register("gtmId")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="metaPixelId">Meta Pixel ID</Label>
                <Input id="metaPixelId" placeholder="1234567890" data-testid="input-meta-pixel-id" {...form.register("metaPixelId")} />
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
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Google Ads</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Requires Google account connected in Settings.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="googleAdsCustomerId">Customer ID</Label>
                <Input id="googleAdsCustomerId" placeholder="123-456-7890" data-testid="input-google-ads-customer-id" {...form.register("googleAdsCustomerId")} />
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground">Meta Ads</h2>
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
            </div>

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

            <div className="flex gap-3">
              <Button type="submit" disabled={updateClient.isPending || isUploading} data-testid="button-save">
                {updateClient.isPending ? "Saving..." : "Save changes"}
              </Button>
              <Link href={`/clients/${clientId}`}>
                <Button type="button" variant="outline" data-testid="button-cancel">Cancel</Button>
              </Link>
            </div>
          </form>
        )}
      </div>
    </ClientLayout>
  );
}
