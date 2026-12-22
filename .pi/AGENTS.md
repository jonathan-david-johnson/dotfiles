# Agents

You are located in my `.pi` configuration directory. This directory is backed up to GitHub for version control and safety.

## The `pi` executable

`pi` is the nvm global bin, `~/.nvm/versions/node/v24.15.0/bin/pi`. It links to
the global package `@earendil-works/pi-coding-agent`, and that package is itself
a symlink to a build slot at
`~/.cache/pi-safe-upgrade/build-<version>-<stamp>/packages/coding-agent`.

`pi_safe_upgrade --execute` builds a new slot from the source checkout at
`~/.cache/pi-mono-tool-groups`, then repoints the global package link. It keeps
the live slot and the previous one (the rollback target) and deletes older ones.
Restart open pi sessions after an upgrade.

`pi_update` is the older in-place rebuild of the source checkout. The running
`pi` does not use that checkout directly anymore, so do not use `pi_update` to
upgrade pi.

## Todo

Track open work in [docs/todo.md](docs/todo.md) and link each item to its plan in `docs/`. Keep deferred ideas in [docs/future.md](docs/future.md).

## Theme

Colors come from three layers: Ghostty, Herdr, and pi. Ghostty has two config
files, and the second one overrides the first. See [docs/theme.md](docs/theme.md) for the
setup, the diagnostic script, and the known failure modes.

## Custom extensions

- **subscription-usage** ([agent/extensions/subscription-usage.ts](agent/extensions/subscription-usage.ts))
  — hand-written replacement for the connector's footer line: a brain-free usage
  status (`5h 8% (2h30m) · wk 17% (3d4h)`, plus model-scoped weekly) for OAuth
  subscription providers (`anthropic`, `openai-codex`). Per-token/API-key models
  fall back to pi's default footer. OpenAI usage comes from the same endpoint as
  `~/Documents/bin/usage` (`chatgpt.com/backend-api/wham/usage`).
- **playwright-mcp** ([agent/extensions/playwright-mcp.ts](agent/extensions/playwright-mcp.ts))
  — bridges `@playwright/mcp` into pi as native tools. It launches **Chrome Agent.app**
  (`~/Applications/`), a copy of Google Chrome with bundle ID `com.jdj.chrome-agent`.
  An AeroSpace rule in `~/.config/aerospace/aerospace.toml` sends that app to
  workspace 9, and your own Chrome (`com.google.Chrome`) is untouched. The copy
  must match the installed Chrome version, because the shared profile
  (`~/.claude/playwright-profile`) rejects an older browser. After a Chrome update, quit
  the agent browser and run [scripts/rebuild-chrome-agent.sh](scripts/rebuild-chrome-agent.sh).
- **bridge-reload** ([agent/extensions/bridge-reload.ts](agent/extensions/bridge-reload.ts))
  — lets the Pi Bridge MCP tool `pi_bridge_reload_session` run `/reload` in a session.
  Polls `~/.pi-bridge/reload/<session-id>.req`, reloads when Pi is idle (after `agent_settled`
  if busy), then writes `<session-id>.ack`. Sessions started before this extension existed must
  be reloaded by hand once. Details: `~/code/mcps/pi_bridge_mcp/README.md`.

## Skills we don't vendor

- **firecrawl** — CLI-scaffolded, not hand-written. Run `firecrawl setup skills` to
  (re)install the firecrawl skill set on a machine when needed.
- **context7** — comes from the `npm:@dreki-gg/pi-context7` package already listed in
  `agent/settings.json` packages; no separate skill copy needed.
