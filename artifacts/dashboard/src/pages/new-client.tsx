import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  useCreateClient,
  useUpdateClient,
  getListClientsQueryKey,
} from "@workspace/api-client-react";
import { queryClient } from "@/lib/queryClient";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft } from "lucide-react";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";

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

function FieldGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-lg p-5 space-y-4">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {children}
    </div>
  );
}

function Field({
  id,
  label,
  placeholder,
  testId,
  required,
  type,
  register,
  error,
}: {
  id: string;
  label: string;
  placeholder: string;
  testId: string;
  required?: boolean;
  type?: string;
  register: ReturnType<typeof useForm<FormValues>>["register"];
  error?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      <Input
        id={id}
        type={type}
        placeholder={placeholder}
        data-testid={testId}
        {...register(id as keyof FormValues)}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export default function NewClient() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();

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

  const isPending = createClient.isPending || updateClient.isPending;

  function onSubmit(values: FormValues) {
    createClient.mutate(
      {
        data: {
          name: values.name,
          domain: values.domain,
          gtmId: values.gtmId || null,
          metaPixelId: values.metaPixelId || null,
        },
      },
      {
        onSuccess: (client) => {
          const hasCredentials =
            values.ga4PropertyId ||
            values.ga4MeasurementId ||
            values.googleAdsCustomerId ||
            values.metaAdsAccountId ||
            values.googleSheetId;

          if (hasCredentials) {
            updateClient.mutate(
              {
                id: client.id,
                data: {
                  credentials: {
                    ga4PropertyId: values.ga4PropertyId || null,
                    ga4MeasurementId: values.ga4MeasurementId || null,
                    googleAdsCustomerId: values.googleAdsCustomerId || null,
                    metaAdsAccountId: values.metaAdsAccountId || null,
                    metaAccessToken: values.metaAccessToken || null,
                    googleSheetId: values.googleSheetId || null,
                  },
                },
              },
              {
                onSettled: () => {
                  queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
                  toast({ title: "Client added", description: `${client.name} has been created.` });
                  setLocation(`/clients/${client.id}`);
                },
              },
            );
          } else {
            queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
            toast({ title: "Client added", description: `${client.name} has been created.` });
            setLocation(`/clients/${client.id}/settings`);
          }
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to create client.", variant: "destructive" });
        },
      },
    );
  }

  const errors = form.formState.errors;

  return (
    <AppLayout>
      <div className="p-6 max-w-xl mx-auto">
        <div className="mb-6">
          <Link href="/clients">
            <button
              className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4"
              data-testid="link-back"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to clients
            </button>
          </Link>
          <h1 className="text-xl font-semibold text-foreground">Add client</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Fill in the client's details. Platform credentials are optional - you can update them at any time in settings.
          </p>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
          <FieldGroup title="Basic info">
            <Field id="name" label="Client name" placeholder="JCH Builders" testId="input-name" required register={form.register} error={errors.name?.message} />
            <Field id="domain" label="Domain" placeholder="jchbuilders.com.au" testId="input-domain" required register={form.register} error={errors.domain?.message} />
          </FieldGroup>

          <FieldGroup title="Google Analytics 4">
            <Field id="ga4PropertyId" label="GA4 Property ID" placeholder="properties/123456789" testId="input-ga4-property-id" register={form.register} />
            <Field id="ga4MeasurementId" label="GA4 Measurement ID" placeholder="G-XXXXXXXXXX" testId="input-ga4-measurement-id" register={form.register} />
          </FieldGroup>

          <FieldGroup title="Google Ads">
            <Field id="googleAdsCustomerId" label="Google Ads Customer ID" placeholder="123-456-7890" testId="input-google-ads-customer-id" register={form.register} />
          </FieldGroup>

          <FieldGroup title="Meta Ads">
            <Field id="metaAdsAccountId" label="Meta Ads Account ID" placeholder="act_1234567890" testId="input-meta-ads-account-id" register={form.register} />
            <Field id="metaAccessToken" label="Meta Access Token" placeholder="EAAxxxx..." testId="input-meta-access-token" type="password" register={form.register} />
          </FieldGroup>

          <FieldGroup title="Google Sheets">
            <Field id="googleSheetId" label="Google Sheet ID" placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms" testId="input-google-sheet-id" register={form.register} />
          </FieldGroup>

          <FieldGroup title="Tracking tags (optional)">
            <Field id="gtmId" label="GTM Container ID" placeholder="GTM-XXXXXXX" testId="input-gtm-id" register={form.register} />
            <Field id="metaPixelId" label="Meta Pixel ID" placeholder="1234567890" testId="input-meta-pixel-id" register={form.register} />
          </FieldGroup>

          <div className="flex gap-3">
            <Button type="submit" disabled={isPending} data-testid="button-create-client">
              {isPending ? "Creating..." : "Create client"}
            </Button>
            <Link href="/clients">
              <Button type="button" variant="outline" data-testid="button-cancel">
                Cancel
              </Button>
            </Link>
          </div>
        </form>
      </div>
    </AppLayout>
  );
}
