import { useState } from "react";
import type {
  ClientActionFunctionArgs,
  ClientLoaderFunctionArgs,
  MetaFunction,
} from "react-router";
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
import { ApiRequestError, api } from "@/lib/api";
import { t, useLocale } from "@/lib/i18n";

export const meta: MetaFunction = () => [{ title: t("settings.login.title") }];

export async function clientLoader({ request }: ClientLoaderFunctionArgs) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next");
  const target = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
  const status = await api.authStatus().catch(() => ({ configured: false, source: null }));
  // Already signed in (or no password configured): straight to the target.
  if (status.configured) {
    const signedIn = await api.server().then(
      () => true,
      () => false,
    );
    if (signedIn) throw redirect(target);
  }
  return { setup: !status.configured, target };
}

export async function clientAction({ request }: ClientActionFunctionArgs) {
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  const setup = form.get("setup") === "1";
  const target = String(form.get("next") ?? "/");
  try {
    // The response sets the session cookie for this origin.
    if (setup) await api.setup(password);
    else await api.login(password);
  } catch (error) {
    if (error instanceof ApiRequestError) {
      if (error.status === 429 && error.retryAfter) {
        return { error: t("settings.login.tooManyAttempts", { seconds: error.retryAfter }) };
      }
      return { error: error.message || t("settings.login.signInFailed") };
    }
    return { error: t("settings.login.signInFailed") };
  }
  return redirect(target);
}

export default function LoginPage() {
  const [locale] = useLocale();
  const loaderData = useLoaderData<typeof clientLoader>();
  const actionData = useActionData<typeof clientAction>();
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
