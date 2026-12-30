# Add MCP servers and plugins

An MCP server gives Claude tools, such as a browser or your issue tracker. A plugin adds commands, skills and servers.
MoonVane has Claude Code make each change, so a terminal has the same ones.

Open Settings (⌘,), then **Servers and plugins**.

![Settings open on Servers and plugins: a field that adds an MCP server over the servers you have, and one that finds a plugin over your plugins](images/servers-and-plugins.png#gh-dark-mode-only)
![Settings open on Servers and plugins: a field that adds an MCP server over the servers you have, and one that finds a plugin over your plugins](images/servers-and-plugins-latte.png#gh-light-mode-only)

## Add a server

1. Paste what the server's page gives you: its address, its command, its whole `claude mcp add` line,
   or its JSON block with one server in it.
2. Read the line under the field. It says where the server is, or what it runs on this computer.
3. Pick where it holds: **Every folder**, only the folder of your session, or **Shared, in .mcp.json**, which everyone who
   has the project gets. A key in a shared one goes to them too.
4. Press ↵.

A server on this computer runs as you, and one on the web gets what Claude sends it. Add only those you trust.

New sessions have the server. To have it in one that is open, add it from the session instead: ⇧⌘M, then **Add a
server**.

## Add a plugin

1. Type what you want it to do, such as `review`.
2. Press **Add** beside the one you want.

The search covers the marketplaces you have. To add another, paste its address, a repository such as `owner/repo`, or the
path of a folder on this computer in the same field.

## Turn off or remove

A plugin has a switch, which keeps it for later. **Remove** takes a plugin or a server away. A plugin from your
organization has neither, and one that comes with Claude Code has only the switch.

To turn a server off without removing it, press ⇧⌘M in a session and use its switch. It is then off for the session's
whole folder, also in the terminal.
