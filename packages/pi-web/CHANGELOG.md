# Changelog

## [Unreleased]

### Changed

- React Router now runs in SPA mode (`ssr: false`): loaders and actions execute in the browser and call `/api` with the same-origin cookie. Removed the SSR-only machinery (in-process `serverFetch`/`loaderFetch`, `RouterContextProvider` load context, the forwarded-scheme URL rewrite that existed for the server-side CSRF check, the pre-paint locale switch). API 401s now send the browser back to `/login` with the deep link preserved.

### Added

- Session tree navigator: fork from any message, "edit from here", navigate between branches; subagent strip and panel; git worktree switcher; `#session` references; `!cmd` shell cards; standalone HTML export; per-session statistics popover.
- Models and providers management: per-model enable switches and provider toggles (written through omp's `enabledModels` / `disabledProviders`), a `models.yml` editor validated by omp's own loader with automatic backups, model test and discovery, provider usage, effective HTTP proxy.
- MCP server management (user and project scope, live JSON-RPC probes), skill install / update / ignore, npm and marketplace plugins, extension files.
- Extension status bar, widgets and notices rendered above the composer.
- 13 color schemes, desktop notifications with an unread favicon badge, VAPID web push with a service worker, installable PWA.
- File previews for PDF, DOCX, SVG, audio and video with HTTP Range support; live file watching; virtualized lists; transcript minimap; debug panel.
- English, 简体中文 and 繁體中文 UI (auto-detected from the browser language).

## [0.1.0] - 2026-11-30

Initial release: web UI for omp agent sessions, rewritten from [agegr/pi-web](https://github.com/agegr/pi-web) on a Bun + Hono + React Router 8 stack.

### Added

- Session list with search, rename, pin, archive, fork and delete; sessions are regular omp sessions.
- Streaming chat transcript (SSE) with tool-call cards, thinking blocks, token/cost footers and older-history paging.
- Composer with `/slash` commands, `@file` mentions, image attachments, steer/follow-up queues, abort, compact, model and thinking-level picker.
- Extension UI requests (`select`, `confirm`, `input`, `editor`, `form`, `notify`) rendered as browser dialogs.
- xterm.js terminals backed by node-pty, file browser/editor with uploads, git status and diff panel.
- Settings: theme, default model, steering/follow-up/interrupt modes, auto-compaction and auto-retry, OAuth/API-key providers, MCP servers and skills, password management.
- Password auth with signed session cookies, Basic auth for API clients (`pi` user), host allow-list and origin checks, global failure backoff.
- `pi-web` CLI (`start`, `dev`, `status`, `stop`, `version`) and a Dockerfile based on the omp image.

### Changed

- Server runs on Bun with Hono via `react-router-hono-server`; the client is a React Router 8 app styled with shadcn/ui on Tailwind 4. Lint/format with Biome.
