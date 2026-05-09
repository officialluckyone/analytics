import { Link } from "wouter";
import { BarChart2, TrendingUp, Target, DollarSign, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <div className="min-h-[100dvh] bg-background flex flex-col">
      <header className="h-14 flex items-center justify-between px-6 border-b border-border">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 bg-primary rounded flex items-center justify-center">
            <BarChart2 className="w-4 h-4 text-primary-foreground" />
          </div>
          <span className="font-semibold text-foreground tracking-tight">Agency Hub</span>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/sign-in">
            <Button variant="ghost" size="sm" data-testid="link-sign-in">Sign in</Button>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="max-w-2xl w-full text-center">
          <div className="inline-flex items-center gap-2 bg-primary/8 text-primary text-xs font-semibold px-3 py-1.5 rounded-full mb-6 tracking-wide uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
            Marketing Analytics
          </div>

          <h1 className="text-4xl sm:text-5xl font-bold text-foreground leading-tight mb-4">
            Client performance,<br />
            <span className="text-primary">all in one place.</span>
          </h1>

          <p className="text-muted-foreground text-lg mb-10 max-w-lg mx-auto">
            GA4, Google Ads, Meta Ads, and webform data — unified across every client, updated in real time.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 mb-14">
            <Link href="/sign-in">
              <Button size="lg" className="gap-2" data-testid="button-get-started">
                Sign in to your team
                <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { icon: TrendingUp, label: "Traffic", desc: "GA4 sessions & users" },
              { icon: Target, label: "Conversions", desc: "Events & form leads" },
              { icon: DollarSign, label: "Ad Spend", desc: "Google + Meta Ads" },
              { icon: BarChart2, label: "Cost / Lead", desc: "Efficiency at a glance" },
            ].map(({ icon: Icon, label, desc }) => (
              <div key={label} className="bg-card border border-border rounded-lg p-4 text-left">
                <div className="w-8 h-8 bg-primary/8 rounded-md flex items-center justify-center mb-3">
                  <Icon className="w-4 h-4 text-primary" />
                </div>
                <p className="text-sm font-semibold text-foreground">{label}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </main>

      <footer className="h-12 flex items-center justify-center border-t border-border">
        <p className="text-xs text-muted-foreground">Agency Hub &mdash; Internal analytics platform</p>
      </footer>
    </div>
  );
}
