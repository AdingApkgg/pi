import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { Form, Link, redirect, useActionData, useLoaderData, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loaderFetch } from "@/lib/api";
import type { AuthStatus } from "@/shared/types";

export const meta: MetaFunction = () => [{ title: "Sign in · pi-web" }];

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next");
  const target = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
  // Relative URLs don't work in Bun's server-side fetch; go through the request origin.
  const status = await loaderFetch<AuthStatus>(request, "/api/auth").catch(() => ({
    configured: false,
    source: null,
  }));
  if (status.configured) {
    const me = await fetch(new URL("/api/server", url.origin), {
      headers: { cookie: request.headers.get("cookie") ?? "" },
    });
    if (me.ok) throw redirect(target);
  }
  return { setup: !status.configured, target };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  const setup = form.get("setup") === "1";
  const target = String(form.get("next") ?? "/");
  const response = await fetch(
    new URL(setup ? "/api/auth/setup" : "/api/auth/login", request.url),
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: request.headers.get("cookie") ?? "" },
      body: JSON.stringify({ password }),
    },
  );
  if (response.ok) {
    const cookie = response.headers.get("set-cookie");
    return redirect(target, { headers: cookie ? { "set-cookie": cookie } : {} });
  }
  const retry = response.headers.get("retry-after");
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return {
    error: retry ? `Too many attempts. Retry in ${retry}s.` : (body.error ?? "Sign in failed"),
  };
}

export default function LoginPage() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [params] = useSearchParams();
  const setup = loaderData.setup || params.get("setup") === "1";
  const target = loaderData.target || params.get("next") || "/";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const mismatch = setup && confirm !== "" && confirm !== password;
  return (
    <main className="bg-background flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">{setup ? "Set a password" : "Sign in"}</CardTitle>
          <CardDescription>
            {setup
              ? "First run: choose a password for the pi-web UI. It is stored hashed in your omp agent directory."
              : "Enter the pi-web password to continue."}
          </CardDescription>
        </CardHeader>
        <Form method="post" className="grid gap-4">
          <input type="hidden" name="next" value={target} />
          {setup && <input type="hidden" name="setup" value="1" />}
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete={setup ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                required
                minLength={setup ? 8 : 1}
              />
            </div>
            {setup && (
              <div className="grid gap-2">
                <Label htmlFor="confirm">Confirm password</Label>
                <Input
                  id="confirm"
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
                {mismatch && <p className="text-destructive text-xs">Passwords do not match</p>}
              </div>
            )}
            {actionData?.error && <p className="text-destructive text-sm">{actionData.error}</p>}
          </CardContent>
          <CardFooter className="flex items-center justify-between gap-2">
            <Link
              to="/sessions"
              className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline"
            >
              Continue without signing in
            </Link>
            <Button type="submit" disabled={setup && (password.length < 8 || mismatch)}>
              {setup ? "Create password" : "Sign in"}
            </Button>
          </CardFooter>
        </Form>
      </Card>
    </main>
  );
}
