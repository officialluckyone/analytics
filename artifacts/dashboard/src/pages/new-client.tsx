import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useCreateClient, getListClientsQueryKey } from "@workspace/api-client-react";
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
});

type FormValues = z.infer<typeof schema>;

export default function NewClient() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const createClient = useCreateClient();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", domain: "", gtmId: "", metaPixelId: "" },
  });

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
          queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
          toast({ title: "Client added", description: `${client.name} has been created.` });
          setLocation(`/clients/${client.id}/settings`);
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to create client.", variant: "destructive" });
        },
      }
    );
  }

  return (
    <AppLayout>
      <div className="p-6 max-w-xl mx-auto">
        <div className="mb-6">
          <Link href="/clients">
            <button className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4" data-testid="link-back">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to clients
            </button>
          </Link>
          <h1 className="text-xl font-semibold text-foreground">Add client</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Create a new client account. You can add platform credentials after.</p>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
          <div className="bg-card border border-border rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-foreground">Basic info</h2>

            <div className="space-y-1.5">
              <Label htmlFor="name">Client name *</Label>
              <Input
                id="name"
                placeholder="JCH Builders"
                data-testid="input-name"
                {...form.register("name")}
              />
              {form.formState.errors.name && (
                <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="domain">Domain *</Label>
              <Input
                id="domain"
                placeholder="jchbuilders.com.au"
                data-testid="input-domain"
                {...form.register("domain")}
              />
              {form.formState.errors.domain && (
                <p className="text-xs text-destructive">{form.formState.errors.domain.message}</p>
              )}
            </div>
          </div>

          <div className="bg-card border border-border rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-foreground">Tracking (optional)</h2>

            <div className="space-y-1.5">
              <Label htmlFor="gtmId">GTM Container ID</Label>
              <Input
                id="gtmId"
                placeholder="GTM-XXXXXXX"
                data-testid="input-gtm-id"
                {...form.register("gtmId")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="metaPixelId">Meta Pixel ID</Label>
              <Input
                id="metaPixelId"
                placeholder="1234567890"
                data-testid="input-meta-pixel-id"
                {...form.register("metaPixelId")}
              />
            </div>
          </div>

          <div className="flex gap-3">
            <Button
              type="submit"
              disabled={createClient.isPending}
              data-testid="button-create-client"
            >
              {createClient.isPending ? "Creating..." : "Create client"}
            </Button>
            <Link href="/clients">
              <Button type="button" variant="outline" data-testid="button-cancel">Cancel</Button>
            </Link>
          </div>
        </form>
      </div>
    </AppLayout>
  );
}
