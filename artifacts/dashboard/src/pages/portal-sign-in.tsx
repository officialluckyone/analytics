import { useState } from "react";
import { useSignIn } from "@clerk/react";
import { useLocation } from "wouter";
import { BarChart2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

/**
 * External-user sign-in page. Username + password only.
 * Managers and client_users sign in with the credentials provisioned
 * by the owner from the Team Settings page.
 *
 * Clerk's managed instance doesn't support username as a sign-in
 * identifier, so we synthesise the email address from the username
 * (username@users.datalens.app) and authenticate against that.
 */
const EMAIL_DOMAIN = "users.datalens.app";

export default function PortalSignIn() {
  const { signIn, setActive, isLoaded } = useSignIn();
  const [, setLocation] = useLocation();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isLoaded || !signIn) return;

    setError(null);
    setLoading(true);

    try {
      const result = await signIn.create({
        identifier: `${username.trim()}@${EMAIL_DOMAIN}`,
        password,
      });

      if (result.status === "complete") {
        await setActive({ session: result.createdSessionId });
        setLocation(`${basePath}/`);
      } else {
        setError("Sign-in incomplete. Please try again.");
      }
    } catch (err: unknown) {
      const clerkErr = err as { errors?: { message: string }[] };
      const msg =
        clerkErr?.errors?.[0]?.message ??
        "Incorrect username or password. Please try again.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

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

      <div className="w-full max-w-sm bg-card border border-border rounded-xl p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-foreground mb-1">Welcome back</h1>
        <p className="text-sm text-muted-foreground mb-5">DataLens — Clear Data, Clear Decisions.</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="portal-username">Username</Label>
            <Input
              id="portal-username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your username"
              required
              data-testid="portal-username-input"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="portal-password">Password</Label>
            <Input
              id="portal-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
              data-testid="portal-password-input"
            />
          </div>

          {error && (
            <p className="text-sm text-destructive bg-destructive/5 border border-destructive/20 rounded-md px-3 py-2">
              {error}
            </p>
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={loading || !isLoaded}
            data-testid="portal-sign-in-button"
          >
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>

      <p className="text-xs text-muted-foreground mt-6 text-center max-w-sm">
        Client &amp; agency portal. If you don't have an account, contact your
        account manager.
      </p>
    </div>
  );
}
