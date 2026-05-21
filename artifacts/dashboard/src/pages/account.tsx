/**
 * Per-user account settings — available to every signed-in role
 * (owner, manager, client_user). Lets the user manage their own:
 *
 *  - Profile picture (Clerk user.setProfileImage)
 *  - Display name (Clerk user.update — first/last name)
 *  - Password (Clerk user.updatePassword — or createPassword if the
 *    account doesn't have one yet, e.g. OAuth-only owners)
 *
 * The username is displayed read-only; email and connected accounts
 * are intentionally hidden per product requirement.
 */
import { useRef, useState } from "react";
import { useUser } from "@clerk/react";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Camera, Loader2, Sun, Moon, Monitor } from "lucide-react";
import { useTheme, type ThemeMode } from "@/hooks/use-theme";
import { cn } from "@/lib/utils";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export default function AccountPage() {
  const { isLoaded, user } = useUser();

  if (!isLoaded) {
    return (
      <AppLayout>
        <div className="max-w-2xl mx-auto p-6 space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      </AppLayout>
    );
  }

  if (!user) {
    return (
      <AppLayout>
        <div className="max-w-2xl mx-auto p-6">
          <p className="text-sm text-muted-foreground">You must be signed in to view this page.</p>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">My account</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your profile picture, display name, and password.
          </p>
        </div>

        <ProfileCard />
        <AppearanceCard />
        <PasswordCard />
      </div>
    </AppLayout>
  );
}

function AppearanceCard() {
  const { mode, setMode } = useTheme();

  const options: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  return (
    <section className="bg-card border border-border rounded-lg p-6 space-y-4" data-testid="card-appearance">
      <div>
        <h2 className="text-base font-semibold text-foreground">Appearance</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Choose how DataLens looks. System follows your operating system setting.
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label="Theme"
        className="grid grid-cols-3 gap-2"
      >
        {options.map(({ value, label, icon: Icon }) => {
          const active = mode === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setMode(value)}
              data-testid={`button-theme-${value}`}
              className={cn(
                "flex flex-col items-center justify-center gap-1.5 rounded-md border px-3 py-3 text-xs font-medium transition-colors",
                active
                  ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary"
                  : "border-border bg-background text-muted-foreground hover:text-foreground hover:bg-accent",
              )}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ProfileCard() {
  const { user } = useUser();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState(
    () => user?.fullName ?? user?.firstName ?? "",
  );
  const [savingName, setSavingName] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  if (!user) return null;

  const username = user.username ?? "—";
  const initials =
    (user.firstName?.[0] ?? username[0] ?? "U").toUpperCase();

  async function handleImagePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // reset so picking the same file again still fires
    if (!file || !user) return;

    if (!file.type.startsWith("image/")) {
      toast({ title: "Please choose an image file", variant: "destructive" });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast({ title: "Image is too large", description: "Maximum size is 5 MB.", variant: "destructive" });
      return;
    }

    setUploadingImage(true);
    try {
      await user.setProfileImage({ file });
      await user.reload();
      toast({ title: "Profile picture updated" });
    } catch (err) {
      toast({
        title: "Could not update profile picture",
        description: clerkError(err),
        variant: "destructive",
      });
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleRemoveImage() {
    if (!user) return;
    setUploadingImage(true);
    try {
      await user.setProfileImage({ file: null });
      await user.reload();
      toast({ title: "Profile picture removed" });
    } catch (err) {
      toast({
        title: "Could not remove picture",
        description: clerkError(err),
        variant: "destructive",
      });
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSaveName() {
    if (!user) return;
    const trimmed = displayName.trim();
    if (trimmed.length === 0) {
      toast({ title: "Display name can't be empty", variant: "destructive" });
      return;
    }
    // Split first word into firstName, the rest into lastName so Clerk's
    // fullName helper keeps working without exposing two separate fields.
    const [first, ...rest] = trimmed.split(/\s+/);
    setSavingName(true);
    try {
      await user.update({
        firstName: first,
        lastName: rest.join(" "),
      });
      await user.reload();
      toast({ title: "Display name updated" });
    } catch (err) {
      toast({
        title: "Could not update display name",
        description: clerkError(err),
        variant: "destructive",
      });
    } finally {
      setSavingName(false);
    }
  }

  const nameDirty = displayName.trim() !== (user.fullName ?? user.firstName ?? "").trim();

  return (
    <section className="rounded-xl border border-border bg-card p-6 space-y-5">
      <h2 className="text-base font-semibold text-foreground">Profile</h2>

      <div className="flex items-center gap-4">
        <Avatar className="h-16 w-16">
          {user.imageUrl ? <AvatarImage src={user.imageUrl} alt={user.fullName ?? username} /> : null}
          <AvatarFallback className="text-lg">{initials}</AvatarFallback>
        </Avatar>
        <div className="flex flex-col gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleImagePick}
            data-testid="input-profile-image"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingImage}
              data-testid="button-upload-image"
            >
              {uploadingImage ? (
                <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" /> Uploading…</>
              ) : (
                <><Camera className="w-3.5 h-3.5 mr-2" /> Change picture</>
              )}
            </Button>
            {user.hasImage && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleRemoveImage}
                disabled={uploadingImage}
                data-testid="button-remove-image"
              >
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">JPG, PNG, or GIF. Max 5 MB.</p>
        </div>
      </div>

      <div className="space-y-3 pt-2">
        <div>
          <Label htmlFor="account-username">Username</Label>
          <Input
            id="account-username"
            value={username}
            disabled
            readOnly
            data-testid="input-account-username"
            className="bg-muted"
          />
          <p className="text-xs text-muted-foreground mt-1">
            Your username is set by your account manager and can't be changed here.
          </p>
        </div>

        <div>
          <Label htmlFor="account-display-name">Display name</Label>
          <Input
            id="account-display-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="How your name appears in DataLens"
            data-testid="input-display-name"
          />
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            onClick={handleSaveName}
            disabled={!nameDirty || savingName}
            data-testid="button-save-name"
          >
            {savingName ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </section>
  );
}

function PasswordCard() {
  const { user } = useUser();
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  if (!user) return null;

  const hasPassword = user.passwordEnabled;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (newPassword.length < 8) {
      toast({ title: "New password must be at least 8 characters", variant: "destructive" });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({ title: "Passwords don't match", variant: "destructive" });
      return;
    }
    if (hasPassword && currentPassword.length === 0) {
      toast({ title: "Please enter your current password", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      // Clerk's updatePassword handles both cases: when the account already
      // has a password we must supply currentPassword; for OAuth-only
      // accounts that have no password yet we omit it to set the first one.
      await user.updatePassword({
        newPassword,
        ...(hasPassword ? { currentPassword } : {}),
        signOutOfOtherSessions: true,
      });
      await user.reload();
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({
        title: hasPassword ? "Password updated" : "Password set",
        description: "Other sessions have been signed out.",
      });
    } catch (err) {
      toast({
        title: "Could not update password",
        description: clerkError(err),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-card p-6 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-foreground">
          {hasPassword ? "Change password" : "Set a password"}
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          {hasPassword
            ? "Choose a strong password you don't use anywhere else."
            : "Your account doesn't have a password yet. Set one to sign in with username + password."}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        {hasPassword && (
          <div>
            <Label htmlFor="current-password">Current password</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              data-testid="input-current-password"
            />
          </div>
        )}
        <div>
          <Label htmlFor="new-password">New password</Label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            data-testid="input-account-new-password"
          />
        </div>
        <div>
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            data-testid="input-confirm-password"
          />
        </div>
        <div className="flex justify-end pt-1">
          <Button type="submit" disabled={saving} data-testid="button-save-password">
            {saving ? "Saving…" : hasPassword ? "Update password" : "Set password"}
          </Button>
        </div>
      </form>
    </section>
  );
}

function clerkError(err: unknown): string {
  const e = err as { errors?: { longMessage?: string; message?: string }[]; message?: string };
  return (
    e?.errors?.[0]?.longMessage ??
    e?.errors?.[0]?.message ??
    e?.message ??
    "Something went wrong. Please try again."
  );
}
