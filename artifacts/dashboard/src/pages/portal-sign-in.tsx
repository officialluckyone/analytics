import { SignIn } from "@clerk/react";
import { BarChart2 } from "lucide-react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

/**
 * External-user sign-in page. Username + password only — Google/social
 * buttons and the sign-up affordance are hidden via Clerk appearance so
 * managers & client_users can only sign in with credentials provisioned
 * by the owner from the Team page.
 */
const portalAppearance = {
  elements: {
    // Hide Google / social buttons completely.
    socialButtons: "hidden",
    socialButtonsBlockButton: "hidden",
    socialButtonsBlockButtonText: "hidden",
    socialButtonsProviderIcon: "hidden",
    // Hide the OR divider that sits between social + password.
    dividerRow: "hidden",
    // Hide "Don't have an account? Sign up" footer.
    footerAction: "hidden",
    footer: "hidden",
    // Hide the "alternative methods" link from the password page.
    alternativeMethods: "hidden",
    alternativeMethodsBlockButton: "hidden",
  },
};

export default function PortalSignIn() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 py-8">
      <div className="flex items-center gap-2.5 mb-6">
        <div className="w-9 h-9 bg-primary rounded flex items-center justify-center">
          <BarChart2 className="w-5 h-5 text-primary-foreground" />
        </div>
        <span className="font-semibold text-lg text-foreground tracking-tight">
          DataLens Portal
        </span>
      </div>
      <SignIn
        routing="path"
        path={`${basePath}/portal`}
        signUpUrl={`${basePath}/portal`}
        forceRedirectUrl={`${basePath}/`}
        fallbackRedirectUrl={`${basePath}/`}
        initialValues={{ username: "" }}
        appearance={portalAppearance}
      />
      <p className="text-xs text-muted-foreground mt-6 text-center max-w-sm">
        Client &amp; agency portal. If you don't have an account, contact your
        account manager.
      </p>
    </div>
  );
}
