import { useState } from "react";
import {
  useGetGoogleAuthStatus,
  useDisconnectGoogle,
  useListTeamUsers,
  useCreateTeamUser,
  useUpdateTeamUser,
  useDeleteTeamUser,
  useResetTeamUserPassword,
  useListClients,
  getGetGoogleAuthStatusQueryKey,
  getListTeamUsersQueryKey,
} from "@workspace/api-client-react";
import type { TeamUser, Client } from "@workspace/api-client-react";
import { queryClient } from "@/lib/queryClient";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CheckCircle,
  XCircle,
  ExternalLink,
  Unlink,
  Plus,
  Trash2,
  KeyRound,
  Users,
} from "lucide-react";
import { formatDistanceToNow, parseISO } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@clerk/react";
import { useMe } from "@/hooks/use-me";
import NoAccess from "@/pages/no-access";

export default function TeamSettings() {
  const { isOwner, isLoading: meLoading, isError } = useMe();
  if (isError) return <NoAccess />;
  if (meLoading) {
    return (
      <AppLayout>
        <div className="p-6 max-w-xl mx-auto space-y-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-24 w-full" />
        </div>
      </AppLayout>
    );
  }
  if (!isOwner) {
    return <NoAccess message="Only the account owner can view team settings." />;
  }
  return (
    <AppLayout>
      <div className="p-6 max-w-3xl mx-auto space-y-8">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Settings</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Platform connections and team configuration
          </p>
        </div>
        <GoogleAccountCard />
        <TeamUsersCard />
      </div>
    </AppLayout>
  );
}

function GoogleAccountCard() {
  const { data: status, isLoading } = useGetGoogleAuthStatus({
    query: { queryKey: getGetGoogleAuthStatusQueryKey() },
  });
  const disconnect = useDisconnectGoogle();
  const { toast } = useToast();
  const { getToken } = useAuth();
  const [isConnecting, setIsConnecting] = useState(false);

  async function handleConnect() {
    setIsConnecting(true);
    try {
      const token = await getToken();
      const res = await fetch("/api/auth/google", {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      });
      if (!res.ok) {
        toast({ title: "Error", description: "Could not start Google login. Please try again.", variant: "destructive" });
        return;
      }
      const { url } = await res.json();
      window.location.href = url;
    } catch {
      toast({ title: "Error", description: "Could not start Google login. Please try again.", variant: "destructive" });
    } finally {
      setIsConnecting(false);
    }
  }

  function handleDisconnect() {
    disconnect.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetGoogleAuthStatusQueryKey() });
        toast({ title: "Disconnected", description: "Google account has been disconnected." });
      },
      onError: () => {
        toast({ title: "Error", description: "Failed to disconnect.", variant: "destructive" });
      },
    });
  }

  return (
    <div className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-9 h-9 rounded-md bg-blue-50 flex items-center justify-center shrink-0">
          <svg viewBox="0 0 24 24" className="w-5 h-5" xmlns="http://www.w3.org/2000/svg">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-semibold text-foreground">Google Account</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Used for GA4, Google Ads, and Google Sheets integrations across all clients.
          </p>
        </div>
      </div>

      {isLoading && (
        <div className="space-y-2 mb-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-48" />
        </div>
      )}

      {status && (
        <div className="mb-4">
          {status.connected ? (
            <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-md px-3 py-2" data-testid="status-google-connected">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>
                Connected
                {status.updatedAt && (
                  <span className="text-green-600 ml-1 text-xs">
                    &mdash; {formatDistanceToNow(parseISO(status.updatedAt), { addSuffix: true })}
                  </span>
                )}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted border border-border rounded-md px-3 py-2" data-testid="status-google-disconnected">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>Not connected</span>
            </div>
          )}
        </div>
      )}

      <div className="flex gap-3">
        {status?.connected ? (
          <>
            <Button variant="outline" size="sm" onClick={handleConnect} className="gap-2" data-testid="button-reconnect-google">
              <ExternalLink className="w-3.5 h-3.5" /> Reconnect
            </Button>
            <Button variant="outline" size="sm" onClick={handleDisconnect} disabled={disconnect.isPending} className="gap-2 text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5" data-testid="button-disconnect-google">
              <Unlink className="w-3.5 h-3.5" /> {disconnect.isPending ? "Disconnecting..." : "Disconnect"}
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={handleConnect} disabled={isConnecting} className="gap-2" data-testid="button-connect-google">
            <ExternalLink className="w-3.5 h-3.5" /> {isConnecting ? "Opening Google…" : "Connect Google account"}
          </Button>
        )}
      </div>
    </div>
  );
}

function TeamUsersCard() {
  const { data: users, isLoading } = useListTeamUsers({
    query: { queryKey: getListTeamUsersQueryKey() },
  });
  const { data: clients } = useListClients();
  const [showCreate, setShowCreate] = useState(false);

  const clientMap = new Map<number, Client>((clients ?? []).map((c) => [c.id, c]));

  return (
    <div className="bg-card border border-border rounded-lg p-5">
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">External users</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Managers can view a hand-picked subset of clients. Client users see only their one client.
            </p>
          </div>
        </div>
        <Button size="sm" className="gap-2" onClick={() => setShowCreate(true)} data-testid="button-new-team-user">
          <Plus className="w-3.5 h-3.5" /> New user
        </Button>
      </div>

      {isLoading && <Skeleton className="h-20 w-full" />}

      {users && users.length === 0 && (
        <div className="text-sm text-muted-foreground text-center py-6 border border-dashed border-border rounded-md">
          No external users yet. Click <span className="font-medium">New user</span> to create one.
        </div>
      )}

      {users && users.length > 0 && (
        <div className="divide-y divide-border border border-border rounded-md overflow-hidden">
          {users.map((u) => (
            <UserRow key={u.id} user={u} clients={clients ?? []} clientMap={clientMap} />
          ))}
        </div>
      )}

      {showCreate && (
        <CreateUserDialog
          clients={clients ?? []}
          onClose={() => setShowCreate(false)}
        />
      )}
    </div>
  );
}

function UserRow({
  user,
  clients,
  clientMap,
}: {
  user: TeamUser;
  clients: Client[];
  clientMap: Map<number, Client>;
}) {
  const [editing, setEditing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [selected, setSelected] = useState<number[]>(user.clientIds);
  const update = useUpdateTeamUser();
  const del = useDeleteTeamUser();
  const { toast } = useToast();

  function save() {
    if (user.role === "client_user" && selected.length !== 1) {
      toast({ title: "Pick exactly one client", variant: "destructive" });
      return;
    }
    update.mutate(
      { id: user.id, data: { clientIds: selected } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTeamUsersQueryKey() });
          setEditing(false);
          toast({ title: "Updated", description: "Client assignments saved." });
        },
        onError: (err: unknown) => {
          toast({ title: "Failed to save", description: errMsg(err), variant: "destructive" });
        },
      },
    );
  }

  function revoke() {
    if (!window.confirm(`Revoke access for "${user.username ?? user.id}"? They will be signed out and unable to log in.`)) {
      return;
    }
    del.mutate(
      { id: user.id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTeamUsersQueryKey() });
          toast({ title: "Access revoked" });
        },
        onError: (err: unknown) => {
          toast({ title: "Failed to revoke", description: errMsg(err), variant: "destructive" });
        },
      },
    );
  }

  return (
    <div className="p-3 bg-background" data-testid={`team-user-${user.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground" data-testid={`team-user-name-${user.id}`}>
              {user.username ?? user.id}
            </span>
            <span className="text-[10px] uppercase tracking-wide bg-muted text-muted-foreground px-1.5 py-0.5 rounded">
              {user.role === "manager" ? "Manager" : "Client user"}
            </span>
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {user.clientIds.length === 0 ? (
              <span className="italic">No clients assigned</span>
            ) : (
              <span>
                {user.clientIds
                  .map((id) => clientMap.get(id)?.name ?? `Client #${id}`)
                  .join(", ")}
              </span>
            )}
          </div>
        </div>
        <div className="flex gap-1 shrink-0">
          {!editing && (
            <Button size="sm" variant="ghost" onClick={() => { setSelected(user.clientIds); setEditing(true); }} data-testid={`button-edit-${user.id}`}>
              Edit
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setResetting(true)} data-testid={`button-reset-pw-${user.id}`}>
            <KeyRound className="w-3.5 h-3.5" />
          </Button>
          <Button size="sm" variant="ghost" onClick={revoke} className="text-destructive hover:text-destructive" data-testid={`button-revoke-${user.id}`}>
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {editing && (
        <div className="mt-3 p-3 border border-border rounded-md bg-muted/30">
          <ClientPicker
            clients={clients}
            selected={selected}
            onChange={setSelected}
            singleSelect={user.role === "client_user"}
          />
          <div className="flex gap-2 mt-3">
            <Button size="sm" onClick={save} disabled={update.isPending} data-testid={`button-save-${user.id}`}>
              {update.isPending ? "Saving..." : "Save"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {resetting && (
        <ResetPasswordDialog
          user={user}
          onClose={() => setResetting(false)}
        />
      )}
    </div>
  );
}

function ClientPicker({
  clients,
  selected,
  onChange,
  singleSelect,
}: {
  clients: Client[];
  selected: number[];
  onChange: (ids: number[]) => void;
  singleSelect: boolean;
}) {
  function toggle(id: number, checked: boolean) {
    if (singleSelect) {
      onChange(checked ? [id] : []);
    } else {
      onChange(checked ? [...selected, id] : selected.filter((x) => x !== id));
    }
  }
  if (clients.length === 0) {
    return <p className="text-xs text-muted-foreground">No clients exist yet — create a client first.</p>;
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto">
      {clients.map((c) => {
        const checked = selected.includes(c.id);
        return (
          <label
            key={c.id}
            className="flex items-center gap-2 text-sm px-2 py-1.5 rounded hover:bg-background cursor-pointer"
          >
            <Checkbox
              checked={checked}
              onCheckedChange={(v) => toggle(c.id, !!v)}
              data-testid={`client-checkbox-${c.id}`}
            />
            <span className="truncate">{c.name}</span>
          </label>
        );
      })}
    </div>
  );
}

function CreateUserDialog({ clients, onClose }: { clients: Client[]; onClose: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"manager" | "client_user">("manager");
  const [selected, setSelected] = useState<number[]>([]);
  const create = useCreateTeamUser();
  const { toast } = useToast();

  function submit() {
    if (username.length < 3 || password.length < 8) {
      toast({ title: "Username must be ≥ 3 chars and password ≥ 8 chars", variant: "destructive" });
      return;
    }
    if (role === "client_user" && selected.length !== 1) {
      toast({ title: "Client users must be assigned to exactly one client", variant: "destructive" });
      return;
    }
    create.mutate(
      { data: { username, password, role, clientIds: selected } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTeamUsersQueryKey() });
          toast({ title: "User created", description: `Share these credentials with the user — they sign in at /portal.` });
          onClose();
        },
        onError: (err: unknown) => {
          toast({ title: "Failed to create user", description: errMsg(err), variant: "destructive" });
        },
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New external user</DialogTitle>
          <DialogDescription>
            Username + password credentials. Share them with the user manually — they sign in at <span className="font-mono">/portal</span>.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="cu-username">Username</Label>
            <Input id="cu-username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" data-testid="input-new-username" />
          </div>
          <div>
            <Label htmlFor="cu-password">Password</Label>
            <Input id="cu-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" data-testid="input-new-password" />
          </div>
          <div>
            <Label htmlFor="cu-role">Role</Label>
            <Select value={role} onValueChange={(v) => { setRole(v as "manager" | "client_user"); setSelected([]); }}>
              <SelectTrigger id="cu-role" data-testid="select-role"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="manager">Manager (multiple clients, view only)</SelectItem>
                <SelectItem value="client_user">Client user (one client, view only)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Client access</Label>
            <ClientPicker
              clients={clients}
              selected={selected}
              onChange={setSelected}
              singleSelect={role === "client_user"}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={create.isPending} data-testid="button-create-user">
            {create.isPending ? "Creating..." : "Create user"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ user, onClose }: { user: TeamUser; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const reset = useResetTeamUserPassword();
  const { toast } = useToast();

  function submit() {
    if (password.length < 8) {
      toast({ title: "Password must be at least 8 characters", variant: "destructive" });
      return;
    }
    reset.mutate(
      { id: user.id, data: { password } },
      {
        onSuccess: () => {
          toast({ title: "Password reset", description: "Share the new password with the user." });
          onClose();
        },
        onError: (err: unknown) => {
          toast({ title: "Failed to reset password", description: errMsg(err), variant: "destructive" });
        },
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>
            Set a new password for <span className="font-medium">{user.username ?? user.id}</span>. They will be signed out of all sessions.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="rp-password">New password</Label>
          <Input id="rp-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" data-testid="input-reset-password" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={reset.isPending} data-testid="button-confirm-reset">
            {reset.isPending ? "Resetting..." : "Reset password"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function errMsg(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Unknown error";
}
