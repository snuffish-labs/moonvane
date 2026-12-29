# 2408. A session can use Claude Code's own login, when you choose it

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

MoonVane's sessions sign in with a token from `claude setup-token`. Such a token can't load
[claude.ai connectors](https://code.claude.com/docs/en/authentication#generate-a-long-lived-token), which Claude Desktop
has. Claude Code's own login can. Tried on a Mac on 2026-12-29
([#2369](https://github.com/snuffish-labs/moonvane/issues/2369)), a session on that login starts, answers and loads them.

The risk is who pays. Signed out, Claude Code goes on without a word with a profile saved in `~/.config/anthropic`, and
that profile's organization is billed. Snuffish picked a choice in Settings › Accounts on 2026-12-29
([#2372](https://github.com/snuffish-labs/moonvane/issues/2372)).

## Decision

- **It is a choice, and off until you turn it on** (`claudeLogin`). The token stays the usual way. The choice counts for
  sessions and Claude's reads alike, so one account pays for all of them. A session that runs keeps what it started with.
- **MoonVane never reads, keeps or passes on the login.** It starts your own Claude Code without a token, and that finds
  its login itself. Signing in and out stays in Claude Code.
- **Nothing else can pay.** Keys, tokens, cloud providers and named profiles are taken out of the environment, and
  `ANTHROPIC_CONFIG_DIR` points at a folder in MoonVane's profile that has to be empty and that nothing can be saved in.
- **Claude Code has to say that your plan pays** before the first message goes out: a `subscriptionType`, no token source,
  no API key, and Anthropic itself as the provider. Anything else stops the session. Neither way stands in for the other.
- **A read-only host asks that first too**, in a Claude Code of its own, since its one prompt goes out as it starts.
- **Connectors reach nothing that only reads.** Read-only reviews, coordinators and Claude's reads load no MCP
  server, so what a stranger wrote in a pull request can't reach your mail through one.

## Consequences

- A read or an answer about a pull request starts a second or two later on this login.
- The commands Claude runs in such a session look in that folder too, so `ant` finds none of your profiles there and
  can't sign in.
- When the login runs out in the middle of a session, the turn fails and says to sign in with Claude Code. That is how the
  docs describe it, and it isn't tried.
- [Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) let a
  person sign in to their own Claude Code with their own plan, and don't let a developer offer claude.ai login in an app.
  We read this as the first. Ask Anthropic before MoonVane is offered to others.
- If a later Claude Code names its login in another way, sessions on it stop and say so, rather than run on a guess.
