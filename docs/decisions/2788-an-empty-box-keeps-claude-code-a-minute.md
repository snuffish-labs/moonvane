# 2788. An empty box keeps Claude Code for a minute

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Claude Code starts at your first key on New session ([decision 2711](2711-claude-code-starts-as-you-write.md)), and ended
when the message box was empty. So taking back what you wrote and writing something else ended it and started another, which
ran the folder's hooks and MCP servers once more and lost the head start.

## Decision

It goes on for a minute after the box is empty, in the same folder. Snuffish approved this on 2026-12-31. It still ends at
once when you leave New session, or pick another folder or a place where it can't start before you send.

While the box is empty nothing starts: a mode or model you pick then is set at your next key.

Not chosen: keeping it until you leave New session. A window left open there would hold a Claude Code you may never use.

## Consequences

- A Claude Code nobody uses can hold about 200 MB for a minute longer than before. It uses no tokens.
- The line under the buttons shows nothing while the box is empty, though one still runs.
