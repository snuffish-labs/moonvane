# Use your claude.ai connectors

A session can reach the connectors you have on claude.ai, such as a calendar or an issue tracker. They come with Claude
Code's own login, so your sessions have to sign in with that in place of MoonVane's token.

![Settings open on Accounts: Sessions sign in with set to Claude Code's login, Claude Code's login works, and Your claude.ai connectors says how many come along](images/connectors.png#gh-dark-mode-only)
![Settings open on Accounts: Sessions sign in with set to Claude Code's login, Claude Code's login works, and Your claude.ai connectors says how many come along](images/connectors-latte.png#gh-light-mode-only)

## Turn them on

1. Run `claude auth login` in a terminal and sign in with your Claude subscription, unless you have.
2. Open Settings (⌘,), then **Accounts**. Under **Claude**, set **Sessions sign in with** to **Claude Code's login**.
3. Wait for **Works** beside the login. The row under it says how many connectors come along.
4. Start a new session. Those that run keep what they started with.

MoonVane never reads or keeps the login; Claude Code does. To go back, pick **MoonVane's token**.

## Pick which ones a session gets

Press ⇧⌘M in a session for its MCP servers. Your connectors are in the list, each with a switch.

A review of a teammate's pull request, a coordinator and Claude's own reads of a pull request never get them.

## When none come

New sessions stop and say so when the login doesn't work. They don't go back to the token by themselves. What the
messages mean, and what **Claude Code found none** can mean, is in
[when something goes wrong](when-something-goes-wrong.md).
