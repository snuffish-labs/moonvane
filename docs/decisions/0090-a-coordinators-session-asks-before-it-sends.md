# 0090. A coordinator's session asks you before it pushes, merges or sends, whatever its mode

- **Status:** Accepted; its card without Always amended by [2301](2301-always-covers-one-kind-of-call.md)
- **Date:** 2026-12-24

## Context

A coordinator writes to its sessions while you are away ([0078](0078-a-coordinator-acts-only-under-your-word.md)), and MoonVane
takes "Push when the tests pass" as a standing rule ([0092](0092-standing-rules-are-yours-alone.md)). In Auto such a session could
run `git push` without a card. Only the prompts said not to, and a prompt isn't a check.

The Agent SDK calls a `PreToolUse` hook before every tool call, in every permission mode and for subagents too. What each
answer does was tried on Claude Code 2.1.355, with a `git push` and a made-up API:

| Way | What it does |
| --- | --- |
| The hook answers "ask" | It comes to MoonVane's card in Manual, Accept edits, Plan and Auto, also over a rule that allows the command. A `PermissionRequest` hook in the user's or the folder's settings may answer first, and then the push runs with no card. |
| The hook answers "allow" once you did | Plan mode ignores it and decides anew. |
| The hook opens the card, waits, then answers "deny" or "ask" | Nothing runs before you answer, in any of the four modes. The "ask" comes to `canUseTool`, which knows that you allowed this call. |

## Decision

- **In a session a coordinator started, MoonVane opens a card before a call that pushes, merges, or sends something to Azure
  DevOps or GitHub,** and the call waits for it. The hook in core's `sends.ts` does it, by the last way above. Sessions you start
  yourself go on as their mode says.
- **It asks when you asked for the push too,** in the session's own chat. A push can't be taken back, MoonVane can't tell whether a
  message covers this one, and one plain rule is easier to trust than two.
- **The card offers Allow and Deny, never Always.** Each call asks anew, so an Allow is no pass that the coordinator's next
  message could use. The core refuses an "always" for it, whoever sends one.
- **A command is read, not searched for words.** `shell-commands.ts` takes a command line apart into the commands it runs, in
  quotes, substitutions, groups, pipes and heredocs. `git`, `gh`, `az` and `curl` are judged by a list of what is known to send
  nothing. So a git command that isn't git's own asks, since it may be an alias.
- **What can't be read plainly asks when it names a push, `gh`, `az` or a write to one of their hosts,** as in `bash -c "git push"`
  or a Python script in a heredoc. An ordinary command such as `git status`, `npm test` or `git commit -m "Add the push button"`
  never does. Some harmless ones ask too, such as `sed` with "git push" in its text.
- **An MCP tool asks when its name or what it is given points to GitHub or Azure DevOps,** unless its name says that it only reads. Its
  card shows everything it is given.
- **A command that a skill runs while it loads is refused** instead, since Claude Code offers no card there. Claude can then run it as a
  command of its own, with the card.

## Consequences

- **What it can't see still goes as the permission mode says:**
  - a script, a task or a git hook of the repository that pushes, such as a release script
  - a command hidden on purpose, such as one put together from parts or read from a file
  - an MCP tool whose name says neither where it sends nor what
  - a program that sends by itself without `git`, `gh`, `az` or their hosts in the command
  - a call that another hook in your settings changes into a push
- So the prompts still say that a push takes your own message, and a session still shouldn't get a token it doesn't need.
- A local `git merge` or `git pull` doesn't ask, as it sends nothing. Merging a pull request does.
- `az` asks for whatever isn't plainly a read, also for the rest of Azure.
- A card waits a week at most. Then Claude Code blocks the call, and nothing was sent.
- The check comes with each start of the session, for as long as MoonVane knows that a coordinator started it. That ends when
  you archive the coordinator, which then can't write to it either.
- Landing pushes by itself on your press ([0088](0088-moonvane-pushes-on-your-press.md)). That is main's, not a session's, and has no
  card.
