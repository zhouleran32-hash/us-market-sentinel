import { ShieldAlert } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isAuthConfigured } from "@/lib/auth/session";
import { getAppMode } from "@/lib/mode";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawNext = typeof params.next === "string" ? params.next : "/";
  const authConfigured = isAuthConfigured();
  const appMode = getAppMode();

  return (
    <main className="bg-background flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center gap-3">
          <div className="bg-card flex h-11 w-11 items-center justify-center rounded-xl border">
            <ShieldAlert className="h-6 w-6 text-amber-500" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Crash-Risk Command Center</h1>
            <p className="text-muted-foreground text-xs">
              Single-user access • {appMode.mode} mode ready
            </p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Sign in</CardTitle>
            <CardDescription>
              Enter your private dashboard password to access market-risk data and local portfolio
              tools.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LoginForm nextPath={rawNext} authConfigured={authConfigured} />
          </CardContent>
        </Card>

        <p className="text-muted-foreground text-center text-xs">
          Educational market-risk monitor only — not financial advice.
        </p>
      </div>
    </main>
  );
}
