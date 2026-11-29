import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { logger } from "@oh-my-pi/pi-utils";

export interface WebEnv {
  port: number;
  host: string;
  hostname: string | null;
  allowedHosts: string[];
  password: string | null;
  passwordFromEnv: boolean;
  idleTimeoutMs: number;
  agentDir: string;
  production: boolean;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function splitList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

let cached: WebEnv | null = null;

export function getWebEnv(): WebEnv {
  if (cached) return cached;
  const hostname = process.env.PI_WEB_HOSTNAME?.trim().toLowerCase() || null;
  const password = process.env.PI_WEB_PASSWORD ?? null;
  const agentDir = getAgentDir();
  const authFile = `${agentDir}/pi-web/auth.json`;
  cached = {
    port: intEnv("PORT", intEnv("PI_WEB_PORT", 8192)),
    host: process.env.PI_WEB_HOST ?? (hostname ? "0.0.0.0" : "127.0.0.1"),
    hostname,
    allowedHosts: splitList(process.env.PI_WEB_ALLOWED_HOSTS),
    password: password && password.length > 0 ? password : null,
    passwordFromEnv: password !== null && password.length > 0,
    idleTimeoutMs: intEnv("PI_WEB_IDLE_TIMEOUT_MS", 10 * 60 * 1000),
    agentDir,
    production: process.env.NODE_ENV === "production",
  };
  logger.info("[pi-web] env", {
    port: cached.port,
    host: cached.host,
    agentDir: cached.agentDir,
    authConfigured: cached.password !== null || Bun.file(authFile).size > 0,
  });
  return cached;
}

/** Path of the stored password hash (used when PI_WEB_PASSWORD is not set). */
export function authFilePath(): string {
  return `${getWebEnv().agentDir}/pi-web/auth.json`;
}

export function storedPasswordExists(): boolean {
  const file = Bun.file(authFilePath());
  return file.size > 0;
}
