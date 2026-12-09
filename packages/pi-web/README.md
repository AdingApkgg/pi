# @adingapkgg/pi-web

Web UI for [omp](https://github.com/can1357/oh-my-pi) (Oh My Pi) agent sessions, running in the browser against the local omp install. Same agent directory, same sessions, same credentials as the TUI — plus terminals, a file browser and git status next to the chat.

Rewritten from scratch on top of the omp SDK (`createAgentSession`), with **Bun + Hono** serving both the API and a **React Router 8 SPA** (no SSR — the app sits behind a password and Cloudflare Access, so server rendering would only add complexity), **Cloudflare Kumo + Tailwind 4 + zustand** in the browser (Phosphor icons, Inter), and **Biome** for lint/format.

## Quick start

```sh
# from the repo root
bun install

cd packages/pi-web
bun run build          # react-router build → build/client + build/server
bun run start          # http://127.0.0.1:8192

# or during development
bun run dev            # Vite dev server with HMR (API served by the same process)
```

First open shows a setup screen to choose a password (stored as a scrypt hash under `<agentDir>/pi-web/auth.json`). Set `PI_WEB_PASSWORD` to provision it from the environment instead.

Installed as a package, the `pi-web` binary wraps the same thing:

```sh
pi-web            # start (needs ./build; otherwise prints how to build)
pi-web --port 9000 --host 0.0.0.0 --cwd ~/src/project
pi-web --daemon   # detach; `pi-web status` / `pi-web stop`
pi-web dev        # Vite dev server
pi-web version
```

## Features

- **Sessions** — list, search, rename, pin, archive, fork and delete sessions across all projects; sessions created here land in omp's regular `sessions/` directory and open in the TUI too. Session tree navigator with fork / "edit from here", subagent strip, git worktree switcher, HTML export, per-session statistics.
- **Chat** — streamed transcript with tool-call cards (diffs for `edit`, images, bash output), collapsible thinking blocks, token/cost footers, older-history paging, minimap, `/slash` commands, `@file` mentions, `#session` references and `!shell` commands in the composer, image attachments, steer / follow-up queues, abort, compact, model and thinking-level picker.
- **Extension UI** — `ask`/`select`/`confirm`/`input`/`editor`/`form` requests from tools and extensions render as dialogs in the browser; status bar entries, widgets and notices pushed by extensions show above the composer.
- **Terminals** — xterm.js terminals backed by node-pty, multiple per session, resumable streams.
- **Files & git** — directory tree with live reload, viewer/editor for text, markdown, images, SVG, PDF, DOCX, audio and video (HTTP Range), upload/mkdir/move/delete, git status and per-file diff.
- **Models & providers** — catalog with per-model enable switches, `models.yml` editor validated by omp's own loader (with backups), model test / discovery, provider usage and effective HTTP proxy, OAuth and API-key providers.
- **Tools** — MCP servers (user and project scope, live JSON-RPC probes), skills (install / update / ignore), npm and marketplace plugins, extension files.
- **Platform** — 13 color schemes on top of light/dark/system, desktop notifications with an unread favicon badge, VAPID web push, installable PWA with offline shell, virtualized lists, debug panel.
- **Languages** — English, 简体中文, 繁體中文 (auto-detected, switchable in Settings → General).
- **Settings** — theme, default model, steering/follow-up/interrupt modes, auto-compaction and auto-retry toggles, notifications and web push, password change.

## Configuration

| Variable                                | Default              | Purpose                                                                                          |
| --------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------ |
| `PI_WEB_PASSWORD`                       | —                    | Session password. When unset, the setup page stores a hash in `<agentDir>/pi-web/auth.json`.     |
| `PI_WEB_HOSTNAME`                       | —                    | Public hostname when serving behind a proxy; also switches the bind host to `0.0.0.0`.           |
| `PI_WEB_ALLOWED_HOSTS`                  | —                    | Extra comma-separated hosts accepted by the DNS-rebinding guard.                                 |
| `PI_WEB_HOST` / `PORT`                  | `127.0.0.1` / `8192` | Bind address and port.                                                                           |
| `PI_WEB_IDLE_TIMEOUT_MS`                | `600000`             | Loaded agent sessions are disposed after this much inactivity (streaming sessions never expire). |
| `PI_CODING_AGENT_DIR` / `PI_CONFIG_DIR` | `~/.omp/agent`       | omp agent directory: credentials, sessions, `mcp.json`, skills.                                  |

Security model: every page and API route requires either the `pi_web_session` cookie or HTTP Basic auth with the fixed username `pi` (`curl -u pi:$PI_WEB_PASSWORD ...`). Non-loopback `Host` headers must be allow-listed, cross-site requests are rejected by `Origin`/`Sec-Fetch-Site` checks, and failed passwords share one global exponential backoff.

## Scripts

| Script                            | What it does                                               |
| --------------------------------- | ---------------------------------------------------------- |
| `bun run dev`                     | Vite dev server (React Router + Hono in the same process). |
| `bun run build`                   | `react-router typegen` + `react-router build`.             |
| `bun run start`                   | Run the production server (`build/server/index.js`, Bun).  |
| `bun run typecheck`               | `bun check` for the server **and** the client tsconfig.    |
| `bun run lint` / `bun run format` | Biome check / write.                                       |
| `bun run test`                    | `bun test` (server and UI tests under `test/`).            |
| `bun run check:i18n`              | Reports UI strings not routed through `t()`.               |

## Layout

```
bin/pi-web.js        CLI wrapper (start / dev / status / stop / version)
src/hono.ts          createHonoServer entry: guards, /api mount, graceful shutdown
src/server/          Hono API: auth, agent registry (omp SDK), sessions, files/git, terminals, settings
src/shared/types.ts  Wire contract shared by server and client (no omp imports)
src/app/             React Router app: root.tsx, routes/, app.css
src/components/      chat transcript, composer, tool cards, sidebar, panels (terminal/files/git)
src/lib, src/hooks   API client, zustand stores, SSE stream hook, theme
```

## Docker

```sh
docker build -f packages/pi-web/Dockerfile -t pi-web .
docker run --rm -p 8192:8192 \
  -e PI_WEB_PASSWORD=change-me -e PI_WEB_HOSTNAME=pi.example.com \
  -v omp-agent:/home/bun/.omp/agent -v "$PWD:/workspace" pi-web
```

## License

MIT, same as omp.
