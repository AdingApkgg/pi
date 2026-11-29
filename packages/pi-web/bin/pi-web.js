#!/usr/bin/env bun
/**
 * `pi-web` launcher: `start` (default), `dev`, `status`, `stop`, `version`.
 *
 * Production builds live in ./build; `--daemon` detaches the server and keeps
 * a pid file under the omp agent dir so `status`/`stop` can find it.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const buildServer = join(packageDir, "build", "server", "index.js");
const pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
const agentDir =
  process.env.PI_CODING_AGENT_DIR || process.env.PI_CONFIG_DIR || join(homedir(), ".omp", "agent");
const stateDir = join(agentDir, "pi-web");
const pidFile = join(stateDir, "pi-web.pid");
const logFile = join(stateDir, "pi-web.log");

const args = process.argv.slice(2);
const command = args[0] && !args[0].startsWith("-") ? args[0] : "start";
const flags = parseFlags(args[0] && !args[0].startsWith("-") ? args.slice(1) : args);

function parseFlags(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const arg = list[i];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    if (eq > 0) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const next = list[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      out[arg.slice(2)] = next;
      i++;
    } else {
      out[arg.slice(2)] = true;
    }
  }
  return out;
}

function help(code) {
  const text = `pi-web ${pkg.version} — browser UI for Oh My Pi

Usage:
  pi-web [start] [--port N] [--host H] [--cwd DIR] [--daemon]   run the built server
  pi-web dev [--port N]                                          Vite dev server with HMR
  pi-web status                                                  show the daemon's pid / health
  pi-web stop                                                    stop the daemon
  pi-web version                                                 print the version

Environment:
  PI_WEB_PASSWORD          password for the web UI (otherwise set on first run)
  PI_WEB_PORT / PI_WEB_HOST  listen address (default 8192, 127.0.0.1)
  PI_WEB_HOSTNAME          public hostname when behind a proxy
  PI_WEB_IDLE_TIMEOUT_MS   unload idle sessions after this long (default 600000)
  PI_CODING_AGENT_DIR      omp agent directory (default ~/.omp/agent)
`;
  process.stdout.write(text);
  process.exit(code);
}

if (flags.help || flags.h) help(0);

function port() {
  const value = Number(flags.port ?? process.env.PI_WEB_PORT ?? 8192);
  return Number.isFinite(value) ? value : 8192;
}

function readPid() {
  try {
    const pid = Number.parseInt(readFileSync(pidFile, "utf8").trim(), 10);
    if (!Number.isFinite(pid)) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

async function health() {
  try {
    const response = await fetch(`http://127.0.0.1:${port()}/healthz`, {
      signal: AbortSignal.timeout(2000),
    });
    return await response.json();
  } catch {
    return null;
  }
}

switch (command) {
  case "version":
    process.stdout.write(`${pkg.name} ${pkg.version}\n`);
    break;

  case "start": {
    if (!existsSync(buildServer)) {
      process.stderr.write(
        `pi-web: production build not found at ${buildServer}\nrun \`bun run dev\` for development or \`bun run build\` first.\n`,
      );
      process.exit(1);
    }
    if (flags.daemon) {
      const existing = readPid();
      if (existing) {
        process.stdout.write(`pi-web already running (pid ${existing})\n`);
        process.exit(0);
      }
      mkdirSync(stateDir, { recursive: true, mode: 0o700 });
      const logFd = openSync(logFile, "a", 0o600);
      const env = { ...process.env, PI_WEB_PORT: String(port()) };
      if (flags.host) env.PI_WEB_HOST = String(flags.host);
      const child = spawn(process.execPath, [buildServer], {
        cwd: flags.cwd ? resolve(String(flags.cwd)) : process.cwd(),
        env,
        detached: true,
        stdio: ["ignore", logFd, logFd],
      });
      child.unref();
      writeFileSync(pidFile, `${child.pid}\n`, { mode: 0o600 });
      process.stdout.write(`pi-web started (pid ${child.pid}), log: ${logFile}\n`);
      break;
    }
    const env = { ...process.env, PI_WEB_PORT: String(port()) };
    if (flags.host) env.PI_WEB_HOST = String(flags.host);
    const child = spawn(process.execPath, [buildServer], {
      cwd: flags.cwd ? resolve(String(flags.cwd)) : process.cwd(),
      env,
      stdio: "inherit",
    });
    child.on("exit", (code, signal) => {
      if (signal) process.kill(process.pid, signal);
      process.exit(code ?? 1);
    });
    break;
  }

  case "dev": {
    const env = { ...process.env, PI_WEB_PORT: String(port()) };
    if (flags.host) env.PI_WEB_HOST = String(flags.host);
    const child = spawn(process.execPath, ["x", "--bun", "vite"], {
      cwd: packageDir,
      env,
      stdio: "inherit",
    });
    child.on("exit", (code, signal) => {
      if (signal) process.kill(process.pid, signal);
      process.exit(code ?? 1);
    });
    break;
  }

  case "status": {
    const pid = readPid();
    if (!pid) {
      const info = await health();
      if (info)
        process.stdout.write(`pi-web is responding on port ${port()} (not started as a daemon)\n`);
      else process.stdout.write("pi-web is not running\n");
      process.exit(info ? 0 : 1);
    }
    const info = await health();
    process.stdout.write(
      `pi-web running (pid ${pid}) on port ${port()}${info ? `, version ${info.version}` : ""}\n`,
    );
    break;
  }

  case "stop": {
    const pid = readPid();
    if (!pid) {
      process.stdout.write("pi-web is not running\n");
      rmSync(pidFile, { force: true });
      process.exit(0);
    }
    process.kill(pid, "SIGTERM");
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        process.kill(pid, 0);
      } catch {
        break;
      }
    }
    rmSync(pidFile, { force: true });
    process.stdout.write(`pi-web stopped (pid ${pid})\n`);
    break;
  }

  default:
    process.stderr.write(`pi-web: unknown command "${command}"\n\n`);
    help(1);
}
