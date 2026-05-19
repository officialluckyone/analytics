import { useEffect, useRef, lazy, Suspense } from "react";
import { ClerkProvider, SignIn, SignUp, Show, useClerk, useAuth } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { setAuthTokenGetter } from "@workspace/api-client-react";

const Clients = lazy(() => import("@/pages/clients"));
const NewClient = lazy(() => import("@/pages/new-client"));
const ClientSettings = lazy(() => import("@/pages/client-settings"));
const ClientDashboard = lazy(() => import("@/pages/client-dashboard"));
const ClientMonthly = lazy(() => import("@/pages/client-monthly"));
const ClientWeekly = lazy(() => import("@/pages/client-weekly"));
const ClientDaily = lazy(() => import("@/pages/client-daily"));
const ClientAnalyticsPage = lazy(() => import("@/pages/client-analytics"));
const ClientGoogleAdsPage = lazy(() => import("@/pages/client-google-ads"));
const ClientMetaAdsPage = lazy(() => import("@/pages/client-meta-ads"));
const ClientConversions = lazy(() => import("@/pages/client-conversions"));
const ClientRawData = lazy(() => import("@/pages/client-raw-data"));
const TeamSettings = lazy(() => import("@/pages/team-settings"));
const NotFound = lazy(() => import("@/pages/not-found"));

function PageSkeleton() {
  return (
    <div className="p-6 space-y-4 max-w-5xl mx-auto">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72" />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-6">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#3B82F6",
    colorForeground: "hsl(222, 47%, 11%)",
    colorMutedForeground: "hsl(215, 16%, 47%)",
    colorDanger: "#DC2626",
    colorBackground: "#F8FAFC",
    colorInput: "hsl(214, 32%, 91%)",
    colorInputForeground: "hsl(222, 47%, 11%)",
    colorNeutral: "hsl(214, 32%, 91%)",
    fontFamily: "'Inter', sans-serif",
    borderRadius: "0.25rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-white rounded-xl w-[440px] max-w-full overflow-hidden shadow-xl border border-border",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-foreground font-semibold",
    headerSubtitle: "text-muted-foreground",
    socialButtonsBlockButtonText: "text-foreground font-medium",
    formFieldLabel: "text-foreground text-sm font-medium",
    footerActionLink: "text-primary font-medium",
    footerActionText: "text-muted-foreground",
    dividerText: "text-muted-foreground",
    identityPreviewEditButton: "text-primary",
    formFieldSuccessText: "text-green-600",
    alertText: "text-foreground",
    logoBox: "flex justify-center mb-2",
    logoImage: "h-10 w-10",
    socialButtonsBlockButton: "border border-border bg-white hover:bg-secondary transition-colors",
    formButtonPrimary: "bg-primary hover:bg-primary/90 transition-colors",
    formFieldInput: "bg-input border-border text-foreground",
    footerAction: "bg-secondary/50",
    dividerLine: "bg-border",
    alert: "border border-border bg-secondary/50",
    otpCodeFieldInput: "bg-input border-border text-foreground",
    formFieldRow: "",
    main: "",
  },
};

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
      />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
      />
    </div>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

function ClerkAuthTokenBridge() {
  const { getToken } = useAuth();

  useEffect(() => {
    setAuthTokenGetter(() => getToken());
    return () => setAuthTokenGetter(null);
  }, [getToken]);

  return null;
}

function HomeRoute() {
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    return <div className="min-h-screen bg-background" />;
  }

  if (isSignedIn) {
    return <Clients />;
  }

  return <Redirect to="/sign-in" />;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Show when="signed-in">{children}</Show>
      <Show when="signed-out">
        <Redirect to="/" />
      </Show>
    </>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={HomeRoute} />
      <Route path="/login" component={SignInPage} />
      <Route path="/sign-in/*?" component={SignInPage} />
      <Route path="/sign-up/*?" component={SignUpPage} />
      <Route path="/clients">
        <ProtectedRoute><Clients /></ProtectedRoute>
      </Route>
      <Route path="/clients/new">
        <ProtectedRoute><NewClient /></ProtectedRoute>
      </Route>
      {/* Client sub-pages — must come before /clients/:id */}
      <Route path="/clients/:id/settings">
        <ProtectedRoute><ClientSettings /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/monthly">
        <ProtectedRoute><ClientMonthly /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/weekly">
        <ProtectedRoute><ClientWeekly /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/daily">
        <ProtectedRoute><ClientDaily /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/analytics">
        <ProtectedRoute><ClientAnalyticsPage /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/google-ads">
        <ProtectedRoute><ClientGoogleAdsPage /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/meta-ads">
        <ProtectedRoute><ClientMetaAdsPage /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/conversions">
        <ProtectedRoute><ClientConversions /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id/raw-data">
        <ProtectedRoute><ClientRawData /></ProtectedRoute>
      </Route>
      <Route path="/clients/:id">
        <ProtectedRoute><ClientDashboard /></ProtectedRoute>
      </Route>
      <Route path="/settings">
        <ProtectedRoute><TeamSettings /></ProtectedRoute>
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey!}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: "Welcome back",
            subtitle: "DataLens — Clear Data, Clear Decisions.",
          },
        },
        signUp: {
          start: {
            title: "Join DataLens",
            subtitle: "Sign up for DataLens",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <ClerkAuthTokenBridge />
        <TooltipProvider>
          <Suspense fallback={<PageSkeleton />}>
            <Router />
          </Suspense>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
