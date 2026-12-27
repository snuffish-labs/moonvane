# 2100. The user signs in to an MCP server through a method the SDK doesn't type

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Some MCP servers need the user to sign in before Claude gets their tools. In a terminal, `/mcp` does it. The Agent SDK
(0.3.355) can do it too: `query.mcpAuthenticate(name)` is in its code, but not in its types or its documentation. It
gives a page to open, and Claude Code itself waits on this computer for the answer and then connects the server. Tried
against a test server, the whole sign-in worked, and nothing said so: the status has to be asked for again.

The other way is to send the user to a terminal for `/mcp`, in a second Claude Code whose sign-in the running session
may not notice.

## Decision

- **MoonVane calls `mcpAuthenticate`** when the running SDK has it. Without it, the error says to use `/mcp` in a
  terminal.
- **What it answers is checked as anything from outside is.** Only an `https` page is opened, or `http` on this
  computer. Any other address is refused.
- **MoonVane never sees the sign-in itself.** Claude Code gets the answer and keeps the token where it keeps its own.
- **A sign-in is waited for five minutes,** by asking for the status every second. After that the next turn, or opening
  the servers, shows how it went.

## Consequences

- An SDK update can rename or remove the method. The user then gets the terminal's way in words, not a broken button.
- When the SDK types it, the cast in `packages/core/src/mcp.ts` goes.
