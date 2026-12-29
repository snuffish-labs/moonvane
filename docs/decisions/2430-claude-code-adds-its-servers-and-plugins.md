# 2430. Claude Code adds its own servers and plugins; MoonVane asks it to

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Claude Desktop adds connectors and plugins from its window. MoonVane only showed those a session had, and you added one
in a terminal. Snuffish picked both a section in Settings and the session's MCP menu for it on 2026-12-29
([#2379](https://github.com/snuffish-labs/moonvane/issues/2379)).

Claude Code keeps MCP servers in `~/.claude.json` and in a project's `.mcp.json`, and plugins in its settings files and
a cache. It changes the first file while sessions run. A server or plugin runs programs as you.

## Decision

- **`claude mcp` and `claude plugin` make every change.** MoonVane writes none of those files, so it can't overwrite what
  a session writes at the same moment, and a terminal sees the same.
- **MoonVane reads the files for the list of servers.** `claude mcp list` starts each server to see if it works, which
  takes seconds and runs them all. Plugins are listed with `claude plugin list --json`, which starts nothing.
- **A key stays in main.** The window gets a server's command or address, without the variables, headers, password and
  query. A new server goes to Claude Code on stdin, so its keys are in no list of processes.
- **Main reads the pasted text itself.** The window says what the text would add, but sends only the text. Main takes
  only one of your projects as the folder, only a plugin that a marketplace offered, and changes only what is there.
- **What it means is said before you add it:** where the server is, or the command it runs as you.
- **Removing a plugin keeps what it saved,** as a click can't be taken back. Adding it again brings that back.

## Consequences

- Arguments in a server's command show in Settings, also when one is a key. Claude Code's own list shows them too.
- A plugin whose marketplace runs a command to install it is refused, with Claude Code's reason. A terminal shows that
  command and asks first.
- A running session keeps the servers and plugins it started with.
- Claude Code takes no server on stdin inside one of its own sessions, so its permission prompt can show it. A MoonVane
  that a session started therefore can't add one, and says why.
