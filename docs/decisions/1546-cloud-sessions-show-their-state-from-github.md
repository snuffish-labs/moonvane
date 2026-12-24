# 1546. A cloud session is a row that takes its state from GitHub, and its chat stays on claude.ai

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Snuffish wants work to go on in the cloud with the laptop closed (2026-12-24). It has to run on the Claude
subscription, with no API key billing and no servers of our own, and it has to survive that an interface Anthropic
never documented changes. Local sessions stay as they are ([0002](0002-kladler-orchestrates.md),
[0030](0030-shared-session-host.md)). A cloud session is one that claude.ai runs, on a clone from GitHub.

There are three amounts to show:

| | Link out | State in rows | Full chat |
| --- | --- | --- | --- |
| In MoonVane | A button that opens claude.ai | A row, Review and Bring home; the chat on claude.ai | The transcript, questions and approvals too |
| Rests on | A documented link | The same link, git and GitHub | The SDK's `/browser` stream, and the login's token |
| Tells you that it waits | No | When Claude wrote so on the pull request | Yes |
| When an undocumented interface changes | Nothing breaks | Nothing breaks | The view stops working |

What we found on 2026-12-24, in Anthropic's docs and in version 0.3.355 of the Agent SDK, whose types we read and
didn't run:

- **Starting has a documented link.** [claude.ai/code
  takes](https://code.claude.com/docs/en/web-quickstart#pre-fill-sessions) a prompt, a repository and an environment.
  You press send there.
- **Reading has nothing documented that an app can use.** The only list is the picker `claude --teleport` shows in a
  terminal. `claude agents --json` covers the sessions on this computer.
- **The SDK's watch doesn't say that a session waits.** `SessionsWatch` is marked alpha. Its frames say `active`,
  `archived` and when something last happened, and nothing of a question.
- **Reading would put the login's token in MoonVane.** The watch asks its host for the account's access token, and the
  chat stream takes it as a header. Anthropic's [terms for
  developers](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) say they may not
  collect, store or pass on claude.ai credentials. Whether that covers an app for one person isn't clear, so we don't
  build on it.

## Decision

**MoonVane shows a cloud session's state in a row, takes that state from GitHub alone, and opens claude.ai for the
chat.**

- **Run in cloud opens the documented link** with the task, the repository and a branch name MoonVane chose. MoonVane
  saves the row before it opens the browser.
- **The brief asks Claude to report on GitHub:** to push early to that branch, to open a draft pull request with the
  first push, and to comment there before it stops to ask you something and when it is done.
- **The row says only what GitHub shows, and when.** It is Opened on claude.ai, Pushed with its commits, Asks you or
  Done. After a while without anything new it says since when. It never says Working or Failed, since GitHub can't
  know.
- **Asks you is also a card in Needs you.** It has Claude's comment, and its button opens the session on claude.ai,
  where you answer.
- **MoonVane reads with the sign-ins you have:** git for the branch, and `gh` for the pull request, as feedback does
  ([0014](0014-feedback-goes-to-a-folder-and-an-issue.md)). Without `gh` the row stops at Pushed and says why.
- **The work comes home as a branch.** Review compares it with the branch it started from. Bring home makes a worktree
  on it in the profile and starts a local session there.
- **MoonVane never reads a claude.ai login,** and calls no claude.ai address that isn't documented. Something
  documented that can change, such as the preview that starts a scheduled task over HTTP, may be added only where the
  link still works without it.

The full chat isn't built. We look at this again when Anthropic documents a way to read a cloud session's state. That
would be a second source for the same row, and GitHub stays the one it falls back to.

## Consequences

- No undocumented interface can break a cloud session in MoonVane, because none is used. If the link stops filling in
  the fields, claude.ai opens empty and you paste the task.
- "Asks you" depends on Claude following its brief. A session can wait without a comment, and then only the age of the
  row's last news hints at it. The first build step measures how often that happens. It is not yet checked.
- A session that failed, or that you never sent, looks like one with no news.
- Questions and answers are in two places: you read the question in Needs you and answer it on claude.ai.
- On a public repository Claude's comments are public, so the brief tells it to keep private details out of them.
- Only repositories on GitHub can go to the cloud. [1639](1639-a-cloud-session-on-azure-devops-reports-in-its-commits.md)
  adds those on Azure DevOps.
- Commits you haven't pushed aren't in the cloud. The window has to say so before you start.
- The link takes no branch, so a cloud session starts from the repository's default branch on GitHub, whatever branch
  the folder is on. The window names that branch and counts the commits and files here that it lacks. MoonVane leaves
  the link's environment out, so claude.ai shows its own pick, which you can change before you send.
- Surfaces, `work_done`, folder trust and phases belong to local sessions. A cloud session gets them once its branch is
  home, in the local session that takes over.
- Cloud sessions count against the same plan limits as local ones.
- We turned down only linking out, since you would have to open claude.ai to find out whether anything had happened. We
  turned down the full chat, since MoonVane's most used view would stand on its least stable part.
