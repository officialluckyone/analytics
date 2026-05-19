import { Link } from "wouter";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NoAccess({ message }: { message?: string }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <div className="w-12 h-12 bg-muted rounded-full flex items-center justify-center mx-auto mb-4">
          <Lock className="w-5 h-5 text-muted-foreground" />
        </div>
        <h1 className="text-lg font-semibold text-foreground mb-1">
          You don't have access to this page
        </h1>
        <p className="text-sm text-muted-foreground mb-5">
          {message ??
            "Your account doesn't have permission to view this. If this is unexpected, please contact your account manager."}
        </p>
        <Link href="/">
          <Button size="sm" variant="outline">
            Go back
          </Button>
        </Link>
      </div>
    </div>
  );
}
