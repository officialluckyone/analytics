import { useEffect, useRef, lazy, Suspense } from "react";
import { ClerkProvider, SignIn, Show, useClerk, useAuth } from "@clerk/react";
import { shadcn } from "@clerk/themes";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { queryClient, queryPersister, PERSIST_MAX_AGE_MS } from "@/lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import { useMe } from "@/hooks/use-me";
import { ThemeProvider } from "@/hooks/use-theme";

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
const AccountPage = lazy(() => import("@/pages/account"));
const PortalSignIn = lazy(() => import("@/pages/portal-sign-in"));
const NoAccess = lazy(() => import("@/pages/no-access"));
// SignUp route removed: this app does not allow self-sign-up. All users are
// provisioned by the owner from the Team page; the very first owner is
// bootstrapped server-side on first sign-in.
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
const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
// proxyUrl is only used with Replit-managed Clerk; for external Clerk it
// must be undefined so the SDK talks directly to clerk.com.
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL || undefined;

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
      {/* No signUpUrl passed — hides the "Don't have an account? Sign up"
          link inside Clerk's SignIn component. Self-sign-up is disabled. */}
      <SignIn
        routing="path"
        path={`${basePath}/admin`}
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
        // Clear both the in-memory cache and the persisted localStorage
        // cache — otherwise a second user signing in on the same browser
        // would briefly see the previous user's hydrated data.
        qc.clear();
        queryPersister?.removeClient();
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

/**
 * Lands an authenticated user on the right starting screen for their role:
 *  - client_user → straight to their one assigned client's Overview
 *  - manager / owner → the client list
 *  - signed-out → portal sign-in page (/portal)
 */
function HomeRoute() {
  const { isLoaded, isSignedIn } = useAuth();
  const { me, isLoading: meLoading, isError } = useMe();

  if (!isLoaded) {
    return <div className="min-h-screen bg-background" />;
  }
  if (!isSignedIn) {
    return <Redirect to="/portal" />;
  }
  if (isError) {
    return <NoAccess message="Your account isn't provisioned for this workspace. Please ask the workspace owner to invite you." />;
  }
  if (meLoading || !me) {
    return <PageSkeleton />;
  }
  if (me.role === "client_user") {
    const id = me.assignedClientIds?.[0];
    if (id) return <Redirect to={`/clients/${id}`} />;
    return <NoAccess message="Your account isn't assigned to a client yet. Please contact your account manager." />;
  }
  return <Clients />;
}

/**
 * Gate that ensures the signed-in user can access this :id client.
 * Used to wrap every per-client route so a manager or client_user can't
 * read another tenant's data simply by typing the URL.
 */
function ClientAccessGate({
  id,
  children,
  ownerOnly = false,
}: {
  id: number;
  children: React.ReactNode;
  ownerOnly?: boolean;
}) {
  const { me, isLoading, isError } = useMe();
  if (isError) return <NoAccess />;
  if (isLoading || !me) return <PageSkeleton />;
  if (ownerOnly && me.role !== "owner") {
    return <NoAccess message="Only the account owner can access this page." />;
  }
  if (me.role !== "owner") {
    const allowed = (me.assignedClientIds ?? []).includes(id);
    if (!allowed) return <NoAccess />;
  }
  // Client users can only view their own client — block sibling client URLs.
  if (me.role === "client_user" && me.assignedClientIds?.[0] !== id) {
    return <NoAccess />;
  }
  return <>{children}</>;
}

function ProtectedRoute({
  children,
  ownerOnly = false,
}: {
  children: React.ReactNode;
  ownerOnly?: boolean;
}) {
  return (
    <>
      <Show when="signed-in">
        {ownerOnly ? <OwnerOnly>{children}</OwnerOnly> : children}
      </Show>
      <Show when="signed-out">
        <Redirect to="/" />
      </Show>
    </>
  );
}

function OwnerOnly({ children }: { children: React.ReactNode }) {
  const { me, isLoading, isError } = useMe();
  if (isError) return <NoAccess />;
  if (isLoading || !me) return <PageSkeleton />;
  if (me.role !== "owner") {
    return <NoAccess message="Only the account owner can access this page." />;
  }
  return <>{children}</>;
}

function PerClientRoute({
  path,
  children,
  ownerOnly = false,
}: {
  path: string;
  children: React.ReactNode;
  ownerOnly?: boolean;
}) {
  return (
    <Route path={path}>
      {(params) => {
        const id = parseInt((params as { id?: string }).id ?? "", 10);
        if (isNaN(id)) return <NotFound />;
        return (
          <ProtectedRoute>
            <ClientAccessGate id={id} ownerOnly={ownerOnly}>
              {children}
            </ClientAccessGate>
          </ProtectedRoute>
        );
      }}
    </Route>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={HomeRoute} />
      <Route path="/login" component={SignInPage} />
      <Route path="/admin/*?" component={SignInPage} />
      {/* Any old sign-up link bounces to the portal sign-in. */}
      <Route path="/sign-up/*?">
        <Redirect to="/portal" />
      </Route>
      <Route path="/portal/*?" component={PortalSignIn} />
      <Route path="/clients">
        <ProtectedRoute><RoleAwareClients /></ProtectedRoute>
      </Route>
      <Route path="/clients/new">
        <ProtectedRoute ownerOnly><NewClient /></ProtectedRoute>
      </Route>
      <PerClientRoute path="/clients/:id/settings" ownerOnly>
        <ClientSettings />
      </PerClientRoute>
      <PerClientRoute path="/clients/:id/monthly"><ClientMonthly /></PerClientRoute>
      <PerClientRoute path="/clients/:id/weekly"><ClientWeekly /></PerClientRoute>
      <PerClientRoute path="/clients/:id/daily"><ClientDaily /></PerClientRoute>
      <PerClientRoute path="/clients/:id/analytics"><ClientAnalyticsPage /></PerClientRoute>
      <PerClientRoute path="/clients/:id/google-ads"><ClientGoogleAdsPage /></PerClientRoute>
      <PerClientRoute path="/clients/:id/meta-ads"><ClientMetaAdsPage /></PerClientRoute>
      <PerClientRoute path="/clients/:id/conversions"><ClientConversions /></PerClientRoute>
      <PerClientRoute path="/clients/:id/raw-data"><ClientRawData /></PerClientRoute>
      <PerClientRoute path="/clients/:id"><ClientDashboard /></PerClientRoute>
      <Route path="/settings">
        <ProtectedRoute ownerOnly><TeamSettings /></ProtectedRoute>
      </Route>
      <Route path="/account">
        <ProtectedRoute><AccountPage /></ProtectedRoute>
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

/**
 * Renders the client list for owners/managers, but for client_users
 * silently redirects to their single client.
 */
function RoleAwareClients() {
  const { me, isLoading, isError } = useMe();
  if (isError) return <NoAccess />;
  if (isLoading || !me) return <PageSkeleton />;
  if (me.role === "client_user") {
    const id = me.assignedClientIds?.[0];
    if (id) return <Redirect to={`/clients/${id}`} />;
    return <NoAccess message="Your account isn't assigned to a client yet." />;
  }
  return <Clients />;
}

/**
 * Wraps the app in a react-query provider. When the user is signed in we
 * use the persisting variant keyed on their Clerk user id, so the dashboard
 * shows last-known numbers instantly on open and quietly refreshes in the
 * background. When the user is signed out — or before Clerk has confirmed
 * who they are — we render the plain in-memory provider with NO hydration,
 * so a different user logging in on the same browser can never see another
 * user's prior data, even for the brief window before the runtime
 * user-switch listener fires.
 */
function AppQueryProvider({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useAuth();

  if (queryPersister && isLoaded && isSignedIn && userId) {
    return (
      <PersistQueryClientProvider
        // Re-mount the provider (and re-evaluate `buster`) whenever the
        // signed-in user changes — guarantees a fresh hydration check.
        key={userId}
        client={queryClient}
        persistOptions={{
          persister: queryPersister,
          maxAge: PERSIST_MAX_AGE_MS,
          // Persisted cache is bucketed per user id. If anyone other than
          // the previous owner of this browser tab signs in, the stored
          // buster will not match and the cache is discarded BEFORE any
          // queries are hydrated — eliminating cross-user data exposure.
          buster: `datalens-v2-${userId}`,
          dehydrateOptions: {
            shouldDehydrateQuery: (q) => q.state.status === "success",
          },
        }}
      >
        {children}
      </PersistQueryClientProvider>
    );
  }

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey!}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/admin`}
      localization={{
        signIn: {
          start: {
            title: "Welcome back",
            subtitle: "DataLens — Clear Data, Clear Decisions.",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <AppQueryProvider>
        <ClerkQueryClientCacheInvalidator />
        <ClerkAuthTokenBridge />
        <TooltipProvider>
          <Suspense fallback={<PageSkeleton />}>
            <Router />
          </Suspense>
          <Toaster />
        </TooltipProvider>
      </AppQueryProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <ThemeProvider>
      <WouterRouter base={basePath}>
        <ClerkProviderWithRoutes />
      </WouterRouter>
    </ThemeProvider>
  );
}

export default App;
