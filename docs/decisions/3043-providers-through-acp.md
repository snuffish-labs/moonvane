# 3043. Run non-Claude providers through ACP and a local MCP bridge

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

MoonVane was built around Claude Code and `@anthropic-ai/claude-agent-sdk`: `SessionHub`, `CardBroker`, the in-process
MCP tool servers (DSL surfaces, phase completion, checklists, findings, answers, app control, coordinator tools),
`read-only-host` and History all imported Claude Agent SDK types or assumed Claude Code transcripts.

Supporting other coding agents — starting with Google Antigravity (`agy`) — without duplicating MoonVane's UI, review,
surface, or permission architecture required choosing:

1. How MoonVane talks to non-Claude agents.
2. How MoonVane exposes its own tools (surfaces, checklists, coordinator tools) to them.
3. How MoonVane keeps its security guarantees (approval cards, send guards, folder trust, read-only isolation) intact
   across providers.
4. How the UI surfaces provider choice without cluttering single-provider workflows.

On 2027-01-01 and 2027-01-02, Snuffish confirmed the scope and picked the UI directions
([#3021](https://github.com/snuffish-labs/moonvane/issues/3021),
[#3028](https://github.com/snuffish-labs/moonvane/issues/3028)): Antigravity (`agy acp`) first, background read-only
asks following the user's default provider, coordinators staying on one provider per coordinator, **Direction A** for
`Settings › Accounts`, and **Direction E** for New session and the sidebar.

## Decision

- **Talk to non-Claude agents over the Agent Client Protocol (ACP) on stdio JSON-RPC 2.0.**
  `packages/core/src/providers/acp/` implements a zero-dependency newline-delimited JSON-RPC 2.0 client (`AcpClient`) and
  a stateful AG-UI stream translator (`AcpTurnTranslator`) that normalizes built-in tool names (`run_command` → `Bash`,
  `replace_file_content` → `Edit`, `write_to_file` → `Write`, `view_file` → `Read`, `search_directory` → `Grep`,
  `find_by_name` → `Glob`) and emits `@tanstack/ai` `StreamChunk`s. `AntigravityProvider` spawns
  `agy acp --process-per-session`, keeps Claude Code on its existing Agent SDK path (`ClaudeProvider`), and plugs both
  behind `SessionProvider` (`packages/core/src/providers/provider.ts`).
- **Serve MoonVane's tool groups over a per-session loopback HTTP MCP bridge (`LocalMcpBridge`).**
  All nine in-process tool groups declare provider-neutral `ToolDef` / `ToolGroup` definitions
  (`packages/core/src/feature.ts`) with zero Claude SDK imports. `ClaudeProvider` wraps them in Claude Agent SDK
  in-process MCP servers; `AntigravityProvider` starts a `127.0.0.1` ephemeral-port Streamable HTTP MCP server
  (`packages/core/src/mcp/local-bridge.ts`) authenticated with a 256-bit random bearer token per session and passes its
  descriptor in ACP `session/new` `mcpServers`.
- **MoonVane owns permissions, send guards, and Always persistence.**
  `CardBroker.decide(ask)` (`packages/core/src/cards/cards.ts`) is provider-neutral. `handleAcpPermission`
  (`packages/core/src/providers/antigravity/permissions.ts`) only sets `fromMoonVaneMcp: true` for tools actually hosted
  on the session's `LocalMcpBridge` (preventing spoofed MCP servers from bypassing approval cards), pins coordinator,
  scheduled, and read-only sessions to ACP's `default` ask mode, and **always replies `allow_once` to ACP** — never
  `allow_always` — so MoonVane's encrypted `always.json` remains the sole owner of remembered permissions.
- **Explicit capability flags gate provider-specific UI.**
  `ProviderCapabilities` (`packages/core/src/protocol.ts`) is sent in `hello` alongside `provider`. Controls backed by
  Claude-only SDK features (effort levels, mid-turn steer, `/btw` aside, turn rewind/remove, extra folders, 5-hour rate
  limits, context category breakdown, MCP connector management, and cloud runs) hide cleanly when the active provider
  reports `false` for that capability.
- **Antigravity history is indexed locally by MoonVane.**
  Because ACP does not define a cross-project history listing API, `AntigravityAgent` records session metadata and turn
  messages in `~/.moonvane/antigravity-sessions/` (`packages/core/src/providers/antigravity/history.ts`), merged into
  `listHistory`, `folderHistory`, `historySession`, `historyMessages`, `historyPreview`, and `searchHistory` so
  Antigravity sessions appear beside Claude Code in History and reopen on Antigravity.
- **Minimal-chrome UI (Settings A, New session & sidebar E).**
  `Settings › Accounts` gains a `Default provider` row and an `Antigravity` status group (no new Settings tab). New
  session keeps its three bottom controls (`Mode`, `Model`, `Folder`) with a grouped `Model` menu (`CLAUDE · DEFAULT` /
  `ANTIGRAVITY`), showing a compact `--info-surface` provider pill inside the `Model` button only when a non-default
  provider is picked. The sidebar shows a provider pill only on non-default rows and only when two or more providers are
  running at the same time.

Not chosen:

- **Direct HTTP/REST integration with the Gemini API.** Re-implementing an agent loop, tool execution, context
  compaction, and file editing inside MoonVane would duplicate what `agy` already provides and require managing API keys
  instead of reusing the user's CLI sign-in.
- **Exposing a free-form "Custom ACP command" setting in v1.** Keeping the ACP internals generic while shipping only
  named, tested providers (`claude` and `antigravity`) avoids arbitrary command execution hazards and untested protocol
  quirks in the first release.
- **Passing `allow_always` through to `agy`.** Letting an external CLI cache broad approval rules would bypass
  MoonVane's per-repository Always scoping, send guards, and `Settings › Permissions` revocation.

## Consequences

- Adding another ACP-capable provider later only requires a small provider module (binary discovery, folder-trust file
  list, capabilities declaration, and UI label) rather than touching `SessionHub`, `CardBroker`, surfaces, or Review.
- Antigravity sessions created outside MoonVane (directly in a terminal) are not listed in MoonVane's History unless
  Antigravity adds a session-listing RPC or a documented on-disk index.
- Claude Code's launch path stays lean: `@moonvane/core/antigravity-env` and the ACP client add zero runtime
  dependencies and never pull the Claude Agent SDK at launch.
