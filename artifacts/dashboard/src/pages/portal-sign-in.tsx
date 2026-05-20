import { useState } from "react";
import { useClerk, useAuth } from "@clerk/react";
import { useLocation } from "wouter";
import { BarChart2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const EMAIL_DOMAIN = "users.datalens.app";

export default function PortalSignIn() {
  const { client, setActive } = useClerk();
  const { isLoaded } = useAuth();
  const [, setLocation] = useLocation();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isLoaded || !client) {
      setError("Authentication is still loading — please wait a moment and try again.");
      return;
    }

    setLoading(true);
    try {
      let result = await client.signIn.create({
        identifier: `${username.trim()}@${EMAIL_DOMAIN}`,
        strategy: "password",
        password,
      });

      if (result.status === "needs_first_factor") {
        result = await result.attemptFirstFactor({
          strategy: "password",
          password,
        });
      }

      if (result.status === "complete") {
        await setActive({ session: result.createdSessionId });
        setLocation("/");
      } else if (result.status === "needs_new_password") {
        setError(
          "Your password needs to be reset before you can sign in. Please ask your account owner to reset it.",
        );
      } else if (result.status === "needs_second_factor") {
        const secondFactors = result.supportedSecondFactors
          ?.map((f) => f.strategy)
          .join(", ");
        setError(
          `Sign-in needs a second step (available: ${
            secondFactors || "none"
          }). Please share this with your account owner.`,
        );
        console.warn("Portal sign-in needs second factor", {
          supportedSecondFactors: result.supportedSecondFactors,
        });
      } else {
        const firstFactors = result.supportedFirstFactors
          ?.map((f) => f.strategy)
          .join(", ");
        setError(
          `Sign-in incomplete (status: ${result.status}${
            firstFactors ? `; available: ${firstFactors}` : ""
          }). Please share this message with your account owner.`,
        );
        console.warn("Portal sign-in incomplete", {
          status: result.status,
          supportedFirstFactors: result.supportedFirstFactors,
        });
      }
    } catch (err: unknown) {
      const clerkErr = err as { errors?: { message: string; longMessage?: string }[] };
      const msg =
        clerkErr?.errors?.[0]?.longMessage ??
        clerkErr?.errors?.[0]?.message ??
        "Incorrect username or password. Please try again.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  const buttonDisabled = loading || !isLoaded;
  const buttonLabel = !isLoaded ? "Loading…" : loading ? "Signing in…" : "Sign in";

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
            disabled={buttonDisabled}
            data-testid="portal-sign-in-button"
          >
            {buttonLabel}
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
