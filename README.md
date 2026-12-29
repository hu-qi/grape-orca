# Grape for Orca (`grape-orca`)

English | [简体中文](README.zh-CN.md)

Grape multi-agent DevOps workbench plugin for Orca desktop, inspired by [`grape-dsh`](https://gitcode.com/grape-dev/grape-dsh) and tailored for Orca's native worktree, terminal, agent launcher, secret store, and MCP ecosystem.

## Features

- **Live Focus (`实时`)**:
  - Pin up to 10 issues across repositories with automatic 20s polling and live Status Bar indicator (`statusBarItems`).
  - Scene-driven pipeline node chain rendering with per-node timing, retry count, actor badges, and `场景外` fallback nodes.
  - Failed/cancelled event redispatch (`POST /api/events/{seq}/redispatch`) with active-takeover guard.
  - Cloud-local **Takeover (`接管`)** flow (`start`, `progress`, `request-finish`, `finish`, `abort`, `release`), including creating an isolated Orca worktree or using an external localized workspace, writing `0700/0600` scripts, materializing uploaded assets, auto-launching an Orca coding agent, and optional git-artifact handoff.
  - Issue actions: enter Issue Chat, confirm completion (`done`), handoff to another scene, or copy issue description to another pipeline.
- **Browse (`浏览`)**:
  - Managed repositories grouped by platform (`gitcode`, `github`, etc.) with filter and collapsible platform groups.
  - Empty-state diagnostics showing `total`, `org_id`, account/organization roles, and redacted copyable diagnostic text.
  - Collapsible Repo Dashboard (30-day metrics, issues, PR merge rate, recent runs).
  - Issue search, status chips, time-sorted pagination, inline **Create Issue** & **Create & Takeover**, and Issue Detail with paginated events timeline (`50/page`, max `200`).
- **Chat (`对话`)**:
  - Create new general or repository-scoped conversations (`+ 新建对话` via `POST /api/chat/conversations`) as well as issue-scoped conversations (`ensure-issue`), Markdown + `[chat_img:...]` image rendering, image upload (`<= 2 MB`), async task polling, message recall, and conversation deletion.
- **Local Worker (`本机`)**:
  - 12-state local+server worker probe (`online`, `not-installed`, `installed-stopped`, `started-waiting-heartbeat`, `identity-mismatch`, `server-online-no-local-process`, `credential-inactive`, `autostart-blocked`, `autostart-throttled`, `read-error`, `probe-failed`, `server-online-probe-failed`).
  - `grape` CLI detection and one-click Python venv install.
  - Atomic worker onboard transaction (`mint rta_` -> run install script -> verify online -> automatic rollback `DELETE` on failure) with streaming logs.
  - Worker start/restart/revoke controls, redacted diagnostic copy, and keepalive auto-start throttled by guardrails.
- **Orca Native Dispatch & Credential Loop**:
  - Dispatch one issue directly into the currently focused Orca workspace, or batch-dispatch up to `maxBatch` (1–8) issues from one repository into separate Git worktrees.
  - Optional once-only automatic write-back (`POST /api/issues/{id}/status` + `clarify`) on `agent.status.changed` (`done`).
  - `agent.launch.before` hook injects `GRAPE_BASE_URL`, `GRAPE_SERVER_URL`, and `0700/0600` `GRAPE_AUTH_FILE` for local workspaces (never on SSH/WSL, and never overwriting existing task-scoped `GRAPE_SESSION_TOKEN` or `GRAPE_AUTH_FILE`).
  - Zero-dependency stdio MCP server (`./mcp/grape-mcp.mjs`, 46 `grape_*` tools) backed by environment credentials, `~/.grape/config.json`, or the live Orca worker IPC credential bridge (`secrets:own`).
- **Version Gate & Feedback**:
  - Non-fail-closed `GET /api/version-gate` checks with 12h snooze for recommendations and upgrade prompt when below `required_min_version`.
  - Built-in feedback modal (`POST /api/feedback` + `GET /api/feedback/mine`) with automatic `Plugin / Orca / OS / Beijing Time` metadata.

## Architecture

- Manifest: `orca-plugin.json` (`manifestVersion: 2`, `execution: "trusted-worker"`, `pluginApi: 1`, `engines.orca >= 1.4.291`)
- Worker: `src/worker.ts` + domain modules in `src/` (zero runtime npm dependencies; runs directly on Node 22+ inside Orca)
- Panel UI: `src/panel.ts` (`"ui": "html"`, `"whenHidden": "keep"`, theme tokens mapped to `--orca-*` CSS variables)
- MCP Server: `mcp/grape-mcp.mjs` (`contributes.mcpServers`)

## Development & Verification

Use Orca's CLI (`/Applications/Orca.app/Contents/Resources/bin/orca` on macOS):

```bash
orca plugin validate ./grape-orca --json
orca plugin check ./grape-orca --json
orca plugin test ./grape-orca --json
orca plugin inspect ./grape-orca --json
```

Notice: Keep `node_modules/` and symlinks out of `grape-orca` — Orca's plugin validator rejects symlinks in plugin content.

To load locally for interactive development (Orca will display requested capabilities and ask you to confirm `--approve <fingerprint>`):

```bash
orca plugin dev load ./grape-orca --json
```

## License

MIT
