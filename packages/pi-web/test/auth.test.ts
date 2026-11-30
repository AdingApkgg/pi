import { describe, expect, it } from "bun:test";
import { Context } from "hono";
import {
  attemptPassword,
  checkThrottle,
  issueToken,
  unauthorized,
  verifyToken,
} from "@/server/auth";

describe("session tokens", () => {
  it("round-trips an issued token and rejects tampering", () => {
    const token = issueToken();
    expect(verifyToken(token)).toBe(true);
    expect(verifyToken(`${token}x`)).toBe(false);
    expect(verifyToken("v1.9999999999.abcdef.00")).toBe(false);
    expect(verifyToken(undefined)).toBe(false);
  });
  it("issues distinct tokens", () => {
    expect(issueToken()).not.toBe(issueToken());
  });
});

describe("failure backoff", () => {
  it("reports throttled after a wrong password and recovers", async () => {
    // Wait out any backoff left by earlier tests/processes.
    for (let i = 0; i < 20 && !(await checkThrottle()); i++) await Bun.sleep(250);
    expect(await attemptPassword("definitely-wrong-password")).toBe("wrong");
    expect(await attemptPassword("definitely-wrong-password")).toBe("throttled");
    for (let i = 0; i < 40 && !(await checkThrottle()); i++) await Bun.sleep(250);
    expect(await checkThrottle()).toBe(true);
  });
});

describe("unauthorized responses", () => {
  it("sends browsers to /login and API clients to a Basic challenge", async () => {
    const page = unauthorized(new Context(new Request("http://localhost:8192/sessions?x=1")));
    expect(page.status).toBe(302);
    expect(page.headers.get("location")).toBe("/login?next=%2Fsessions%3Fx%3D1");
    const api = unauthorized(new Context(new Request("http://localhost:8192/api/sessions")));
    expect(api.status).toBe(401);
    expect(api.headers.get("www-authenticate")).toContain('Basic realm="Pi Web"');
    // Browser fetches must not be challenged (Chromium would wait on an auth prompt forever).
    const browser = unauthorized(
      new Context(
        new Request("http://localhost:8192/api/sessions", {
          headers: { "sec-fetch-mode": "same-origin", "sec-fetch-site": "same-origin" },
        }),
      ),
    );
    expect(browser.status).toBe(401);
    expect(browser.headers.get("www-authenticate")).toBeNull();
  });
});
