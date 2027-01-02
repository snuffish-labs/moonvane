# Use Antigravity and other providers

MoonVane can run sessions with Claude Code or with Google Antigravity (`agy`), and you can run sessions from both side
by side in the same window. Your surfaces, git Review, approval cards, folder trust and History work the same way under
both.

## Set up Antigravity

1. Install the Antigravity CLI (`agy`) and sign in with `agy login` in a terminal. MoonVane talks to `agy` over
   the Agent Client Protocol (ACP) and never reads or stores your login.
2. Open Settings (⌘,), then **Accounts**. Under **Antigravity**, check that **Antigravity CLI (agy)** says **Works**.
   If you just signed in, press **Check again**.
3. If you want new sessions and background reads (such as pull request first reads and plan drafts) to start with
   Antigravity by default, switch **New sessions start with** under **Default provider** to **Antigravity**.

If Antigravity is installed at a custom path, set `MOONVANE_AGY` in your environment before launching MoonVane.

## Pick a provider for one session

On **New session**, open the **Model** menu under the message box. Models are grouped by provider, with your default
provider first (marked **DEFAULT**):

- Pick any Claude model to start a Claude Code session.
- Pick any Antigravity model to start an Antigravity session.

When you pick a model from a non-default provider, the **Model** button shows a compact **Antigravity** (or **Claude**)
pill beside the model name so you can tell before you send.

## Tell providers apart in the sidebar and History

- **Sidebar:** While every open session uses the same provider, rows stay clean with no extra badge. As soon as two or
  more providers are running at the same time, non-default session rows show a compact provider pill beside their status
  so you can tell them apart at a glance.
- **History:** Past sessions from non-default providers carry the same provider pill. Reopening or continuing a past
  session starts it again on the provider that ran it.

## What differs between providers

Some controls depend on features only Claude Code exposes today. When you are in an Antigravity session, MoonVane hides
controls that Antigravity does not support, such as effort levels, mid-turn steering, `/btw` asides, turn rewind, extra
folders, Claude's 5-hour rate-limit meter, context category breakdowns, MCP connector toggles, Back to CLI and running
in the cloud on claude.ai. If Claude reaches its 5-hour or weekly limit while Antigravity is your default provider or
open alongside Claude, the limit banner specifies that only Claude sessions pause while Antigravity schedules,
coordinators and sessions continue to run.

Approval cards, **Always** rules, folder trust (`GEMINI.md`, `.gemini/settings.json`, `.gemini/mcp.json`, `.agents` and
`.moonvane`), send guards on `git push`, DSL surfaces and checklists all work in Antigravity sessions as they do in
Claude Code.
