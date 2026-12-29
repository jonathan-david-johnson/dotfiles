# Pi Config

My pi coding agent configuration. See [pi.dev](https://pi.dev).

This directory is the source of truth for the tracked parts of `~/.pi/agent/`. `install.sh` at the dotfiles root links them in. `~/.pi/agent` itself stays a real directory, because pi keeps auth, sessions, and package installs there, and Omarchy adds its own skills and theme.

## Layouts

`settings.json` and `mcp.json` are per machine and not in git. The shared parts are in `agent/settings.shared.json` and `agent/mcp.shared.json`.

| Machine | Shell, tmux, git | pi config |
|---|---|---|
| macOS | The files in this repo | `~/.pi` links to this directory, so pi reads it directly |
| `pop` (Pop!_OS) | The same files as macOS, linked by `install.sh --shell-only` | Copied from the Mac by `scripts/sync-to-pop.sh` |
| Omarchy (future) | `omarchy.zshrc` and `starship.omarchy.toml` | `install.sh` links and merges the tracked files |

On macOS, a change to a shared file has no effect until you copy it into the live file. To share a setting, add it to the shared file.

On `pop`, do not run `install.sh` without `--shell-only`, because it would replace the pi extensions that `sync-to-pop.sh` manages. Keep pop-only settings in `.config/zsh/.zshrc.local`, `.config/git/config.local`, and `.config/tmux/local.conf`.

## What `install.sh` does for pi on Omarchy

| Item | How |
|---|---|
| `models.json`, `agents/`, `extensions/`, `prompts/` | Linked whole |
| `skills/*`, `themes/*` | Each entry linked separately, so other tools can add their own |
| Matt Pocock skills (grill-with-docs, handoff, improve-codebase-architecture, tdd) | Linked from a clone at `~/code/mattpocock/skills` (cloned if missing) |
| `settings.json`, `mcp.json` | Merged, not linked: existing file, then `agent/<name>.shared.json`, then `agent/<name>.local.json` (this machine, gitignored) |

Put per-machine settings (`theme`, `defaultModel`, `hideThinkingBlock`) in `agent/settings.local.json`. To turn off a shared MCP server on one machine, add `"<name>": { "enabled": false }` under `mcpServers` in `agent/mcp.local.json`.

Packages in `settings.shared.json` (pi-clarity, context7, remote-pi) install automatically on first start.

## New Omarchy machine

1. Install pi, then run `./install.sh` from the dotfiles root.
2. Run `/login` for each provider and `/mcp` to sign in to MCP servers. Credentials are per machine and not in git.
3. Optional: run `mise install` to install the editor language servers in `.config/mise/config.toml`.

## Updating config

Pull the dotfiles repo. On Linux, then run `./install.sh`. Changes take effect after `/reload` or restarting pi.

## Documentation

- [Open work](docs/todo.md) and [future ideas](docs/future.md)
- [Compaction implementation and validation plan](docs/compaction-plan.md)
- [Theme setup and troubleshooting](docs/theme.md)
