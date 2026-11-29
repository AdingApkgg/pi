# Changelog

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

- Server runs on Bun with Hono via `react-router-hono-server`; the client is server-side rendered with React Router 8 and styled with shadcn/ui on Tailwind 4. Lint/format with Biome.
