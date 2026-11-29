import { describe, expect, it } from "bun:test";
import { Context } from "hono";
import { hostAllowed, publicRequestUrl, requestOriginAllowed } from "@/server/security";

function ctx(path: string, headers: Record<string, string>): Context {
  return new Context(new Request(`http://127.0.0.1:8192${path}`, { headers }));
}

describe("hostAllowed", () => {
  it("accepts loopback and IP literals", () => {
    expect(hostAllowed("localhost:8192")).toBe(true);
    expect(hostAllowed("127.0.0.1:8192")).toBe(true);
    expect(hostAllowed("[::1]:8192")).toBe(true);
    expect(hostAllowed("192.168.1.20")).toBe(true);
  });
  it("rejects foreign hostnames (DNS rebinding guard)", () => {
    expect(hostAllowed("evil.example.com")).toBe(false);
    expect(hostAllowed("evil.example.com:8192")).toBe(false);
    expect(hostAllowed(undefined)).toBe(false);
  });
});

describe("requestOriginAllowed", () => {
  it("allows requests without an Origin header", () => {
    expect(requestOriginAllowed(ctx("/api/health", {}))).toBe(true);
  });
  it("allows same-origin posts using the Host header", () => {
    const c = ctx("/api/auth/login", {
      host: "localhost:8192",
      origin: "http://localhost:8192",
    });
    expect(requestOriginAllowed(c)).toBe(true);
  });
  it("rejects cross-site and mismatched origins", () => {
    expect(
      requestOriginAllowed(ctx("/", { host: "localhost:8192", "sec-fetch-site": "cross-site" })),
    ).toBe(false);
    expect(
      requestOriginAllowed(ctx("/", { host: "localhost:8192", origin: "http://evil.example.com" })),
    ).toBe(false);
  });
  it("honours a consistently rewritten proxy origin", () => {
    const c = ctx("/", {
      host: "127.0.0.1:8192",
      origin: "https://pi.example.com",
      "x-forwarded-proto": "https",
      "x-forwarded-host": "pi.example.com",
    });
    expect(requestOriginAllowed(c)).toBe(true);
  });
});

describe("publicRequestUrl", () => {
  it("rewrites the plain-socket scheme to the forwarded one", () => {
    const request = new Request("http://omp.saop.cc/login.data?x=1", {
      headers: { host: "omp.saop.cc", "x-forwarded-proto": "https" },
    });
    expect(publicRequestUrl(request)?.href).toBe("https://omp.saop.cc/login.data?x=1");
  });
  it("leaves direct requests untouched", () => {
    const request = new Request("http://127.0.0.1:8192/sessions", {
      headers: { host: "127.0.0.1:8192" },
    });
    expect(publicRequestUrl(request)).toBeNull();
  });
  it("keeps the socket scheme when nothing was forwarded", () => {
    const request = new Request("http://localhost:8192/", { headers: { host: "localhost:8192" } });
    expect(publicRequestUrl(request)).toBeNull();
  });
});
