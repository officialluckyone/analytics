import { useUser, useClerk } from "@clerk/react";
import { Link, useLocation, useParams } from "wouter";
import {
  BarChart2,
  Users,
  Settings,
  UserCircle,
  LogOut,
  Menu,
  X,
  ArrowLeft,
  LayoutDashboard,
  CalendarRange,
  CalendarDays,
  CalendarClock,
  Search,
  Share2,
  TrendingUp,
  Database,
  Globe,
  LineChart,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useGetClient, getGetClientQueryKey } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/use-me";

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isOwner } = useMe();

  const globalNav = [
    { href: "/clients", label: "Clients", icon: Users },
    { href: "/account", label: "My account", icon: UserCircle },
    ...(isOwner ? [{ href: "/settings", label: "Settings", icon: Settings }] : []),
  ];

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-60 bg-sidebar border-r border-sidebar-border flex flex-col transition-transform duration-200",
          "lg:static lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="h-14 flex items-center gap-2.5 px-4 border-b border-sidebar-border shrink-0">
          <div className="w-7 h-7 bg-primary rounded flex items-center justify-center">
            <BarChart2 className="w-4 h-4 text-primary-foreground" />
          </div>
          <span className="font-semibold text-sidebar-foreground tracking-tight">DataLens</span>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2">
          {globalNav.map(({ href, label, icon: Icon }) => {
            const active = location === href || location.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                data-testid={`nav-${label.toLowerCase()}`}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors mb-0.5",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-t border-sidebar-border">
          <Link
            href="/account"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 px-2 py-1.5 mb-1 rounded-md hover:bg-sidebar-accent/60 transition-colors"
            data-testid="link-account"
          >
            {user?.imageUrl ? (
              <img
                src={user.imageUrl}
                alt={user.fullName ?? user.username ?? "Account"}
                className="w-7 h-7 rounded-full object-cover shrink-0"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                {user?.firstName?.[0] ?? user?.username?.[0]?.toUpperCase() ?? "U"}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-sidebar-foreground truncate">
                {user?.fullName ?? user?.username ?? "User"}
              </p>
            </div>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2 text-sidebar-foreground/60 hover:text-white/90 h-8 px-2"
            onClick={() => signOut()}
            data-testid="button-sign-out"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </Button>
        </div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-14 flex items-center gap-3 px-4 border-b border-border bg-background lg:hidden shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setMobileOpen(!mobileOpen)}
            data-testid="button-mobile-menu"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </Button>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-primary rounded flex items-center justify-center">
              <BarChart2 className="w-3.5 h-3.5 text-primary-foreground" />
            </div>
            <span className="font-semibold text-sm">DataLens</span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

const CLIENT_NAV = (id: number, isOwner: boolean) => [
  { href: `/clients/${id}`, label: "Overview", icon: LayoutDashboard, exact: true },
  { href: `/clients/${id}/monthly`, label: "Monthly", icon: CalendarRange },
  { href: `/clients/${id}/weekly`, label: "Weekly", icon: CalendarDays },
  { href: `/clients/${id}/daily`, label: "Daily", icon: CalendarClock },
  { href: `/clients/${id}/analytics`, label: "Google Analytics", icon: LineChart },
  { href: `/clients/${id}/google-ads`, label: "Google Ads", icon: Search },
  { href: `/clients/${id}/meta-ads`, label: "Meta Ads", icon: Share2 },
  { href: `/clients/${id}/conversions`, label: "Conversions", icon: TrendingUp },
  { href: `/clients/${id}/raw-data`, label: "Raw Data", icon: Database },
  ...(isOwner
    ? [{ href: `/clients/${id}/settings`, label: "Settings", icon: Settings }]
    : []),
];

export function ClientLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id: string }>();
  const clientId = parseInt(params.id ?? "0");
  const [location] = useLocation();
  const { user } = useUser();
  const { signOut } = useClerk();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isOwner, canSeeClientList } = useMe();

  const { data: client, isLoading: clientLoading } = useGetClient(clientId, {
    query: { enabled: !!clientId && !isNaN(clientId), queryKey: getGetClientQueryKey(clientId) },
  });

  const navItems = CLIENT_NAV(clientId, isOwner);

  function isActive(href: string, exact?: boolean) {
    if (exact) return location === href;
    return location === href || location.startsWith(href + "/");
  }

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-60 bg-sidebar border-r border-sidebar-border flex flex-col transition-transform duration-200",
          "lg:static lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="h-14 flex items-center gap-2.5 px-4 border-b border-sidebar-border shrink-0">
          <div className="w-7 h-7 bg-primary rounded flex items-center justify-center">
            <BarChart2 className="w-4 h-4 text-primary-foreground" />
          </div>
          <span className="font-semibold text-sidebar-foreground tracking-tight">DataLens</span>
        </div>

        {canSeeClientList && (
          <div className="px-2 pt-3">
            <Link
              href="/clients"
              onClick={() => setMobileOpen(false)}
              data-testid="nav-home"
              className="flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              Clients
            </Link>
          </div>
        )}

        <div className="px-4 py-3">
          {clientLoading ? (
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-32 bg-white/10" />
              <Skeleton className="h-3 w-24 bg-white/10" />
            </div>
          ) : client ? (
            <div className="flex items-center gap-2.5">
              {client.logoUrl ? (
                <img
                  src={client.logoUrl}
                  alt={client.name}
                  className="h-7 w-7 rounded object-contain bg-white/10 shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded bg-white/10 flex items-center justify-center shrink-0">
                  <Globe className="w-3.5 h-3.5 text-sidebar-foreground/60" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-sidebar-foreground truncate">{client.name}</p>
                <p className="text-xs text-sidebar-foreground/50 truncate">{client.domain}</p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mx-4 border-t border-sidebar-border mb-1" />

        <nav className="flex-1 overflow-y-auto py-1 px-2">
          {navItems.map(({ href, label, icon: Icon, exact }) => {
            const active = isActive(href, exact);
            return (
              <Link
                key={href}
                href={href}
                data-testid={`nav-${label.toLowerCase().replace(/\s+/g, "-")}`}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors mb-0.5",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-t border-sidebar-border">
          <Link
            href="/account"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 px-2 py-1.5 mb-1 rounded-md hover:bg-sidebar-accent/60 transition-colors"
            data-testid="link-account"
          >
            {user?.imageUrl ? (
              <img
                src={user.imageUrl}
                alt={user.fullName ?? user.username ?? "Account"}
                className="w-7 h-7 rounded-full object-cover shrink-0"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                {user?.firstName?.[0] ?? user?.username?.[0]?.toUpperCase() ?? "U"}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-sidebar-foreground truncate">
                {user?.fullName ?? user?.username ?? "User"}
              </p>
            </div>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2 text-sidebar-foreground/60 hover:text-white/90 h-8 px-2"
            onClick={() => signOut()}
            data-testid="button-sign-out"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </Button>
        </div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-14 flex items-center gap-3 px-4 border-b border-border bg-background lg:hidden shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setMobileOpen(!mobileOpen)}
            data-testid="button-mobile-menu"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </Button>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-primary rounded flex items-center justify-center">
              <BarChart2 className="w-3.5 h-3.5 text-primary-foreground" />
            </div>
            <span className="font-semibold text-sm">{client?.name ?? "DataLens"}</span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
