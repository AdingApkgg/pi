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
import { loaderFetch, serverFetch } from "@/lib/api";
import { t, useLocale } from "@/lib/i18n";
import type { AuthStatus } from "@/shared/types";

export const meta: MetaFunction = () => [{ title: t("settings.login.title") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next");
  const target = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
  const status = await loaderFetch<AuthStatus>(request, "/api/auth").catch(() => ({
    configured: false,
    source: null,
  }));
  if (status.configured) {
    const me = await serverFetch(request, "/api/server").catch(() => null);
    if (me?.ok) throw redirect(target);
  }
  return { setup: !status.configured, target };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  const setup = form.get("setup") === "1";
  const target = String(form.get("next") ?? "/");
  const response = await serverFetch(request, setup ? "/api/auth/setup" : "/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (response.ok) {
    const cookie = response.headers.get("set-cookie");
    return redirect(target, { headers: cookie ? { "set-cookie": cookie } : {} });
  }
  const retry = response.headers.get("retry-after");
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return {
    error: retry
      ? t("settings.login.tooManyAttempts", { seconds: retry })
      : (body.error ?? t("settings.login.signInFailed")),
  };
}

export default function LoginPage() {
  const [locale] = useLocale();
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
          <CardTitle className="text-xl">
            {setup
              ? t("settings.login.setupTitle", undefined, locale)
              : t("settings.login.signIn", undefined, locale)}
          </CardTitle>
          <CardDescription>
            {setup
              ? t("settings.login.setupDescription", undefined, locale)
              : t("settings.login.description", undefined, locale)}
          </CardDescription>
        </CardHeader>
        <Form method="post" className="grid gap-4">
          <input type="hidden" name="next" value={target} />
          {setup && <input type="hidden" name="setup" value="1" />}
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="password">{t("settings.login.password", undefined, locale)}</Label>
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
                <Label htmlFor="confirm">
                  {t("settings.login.confirmPassword", undefined, locale)}
                </Label>
                <Input
                  id="confirm"
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
                {mismatch && (
                  <p className="text-destructive text-xs">
                    {t("settings.login.passwordMismatch", undefined, locale)}
                  </p>
                )}
              </div>
            )}
            {actionData?.error && <p className="text-destructive text-sm">{actionData.error}</p>}
          </CardContent>
          <CardFooter className="flex items-center justify-between gap-2">
            <Link
              to="/sessions"
              className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline"
            >
              {t("settings.login.continueWithout", undefined, locale)}
            </Link>
            <Button type="submit" disabled={setup && (password.length < 8 || mismatch)}>
              {setup
                ? t("settings.login.createPassword", undefined, locale)
                : t("settings.login.signIn", undefined, locale)}
            </Button>
          </CardFooter>
        </Form>
      </Card>
    </main>
  );
}
