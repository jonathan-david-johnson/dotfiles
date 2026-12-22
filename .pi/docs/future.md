# Tighten Pi Bridge authentication

Context: the bridge (OAuth 2.1 with a passphrase, loopback-only listener behind Tailscale Funnel, hashed tokens) is well built, but one passphrase guards remote shell access to every Pi session. A spawn tool would raise the stakes. Ideas for later, roughly by priority:

- Use a long random passphrase (a generated one stored in a password manager), and rotate it if it was ever short or reused.
- Create ~/.pi-bridge/config.json and set `allowedCwds` so only listed project folders are visible and controllable. Today it is empty, so every session is exposed.
- Shorten refresh-token lifetime from 30 days, so a stolen token expires sooner.
- Optionally allowlist Anthropic's published outbound IP ranges at the Funnel/proxy layer. Recent calls came from 160.79.106.180.
- Persist the failed-login counter and lockout state across restarts. Today a restart resets it (11 starts logged so far).
- Make the 5-failure lockout per client or per IP, not global, so an attacker can't lock the owner out for 15 minutes at a time.
- Stop old clients from being evicted by anyone: the server keeps at most 20 registered clients and deletes the oldest, and anyone can register 20 per hour. Consider limiting registration or pinning the known Claude client.
- Add alerting on failed logins, bad origins and rejected registrations (they only go to ~/.pi-bridge/audit.log now).
- Revoke the whole token family when a used refresh token is replayed.
- Make server.err.log mode 0600 (it is 0644 now; protected in practice by its 0700 directory).
- For the spawn tool: fixed program, task passed as a separate argument never in a shell string, allowed folders only, spawn cap, log every spawn.

# Compaction ideas to revisit

Start with the [compaction plan](compaction-plan.md). Revisit these ideas only if replay or telemetry shows a problem:

- If repeated summaries lose constraints, try keeping the active request verbatim. Test what happens when a newer instruction supersedes it.
- If compaction requests exceed the context window, test reducing oversized tool content before dropping old messages. The oldest message may contain the original task.
- If context fills again immediately, measure cumulative file lists and retained tool output before adding a retry limit or pinning more output.
- Change queue handling only for a reproducible lost or duplicate message. Pi already tests steering and follow-up delivery around compaction.

Compare [Codex’s local compaction](https://github.com/openai/codex/blob/main/codex-rs/core/src/compact.rs) with [Claude Code’s documented context management](https://code.claude.com/docs/en/how-claude-code-works). Their retention policies are alternatives, not requirements for Pi.
