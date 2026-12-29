# 2391. Claude looks at the running app without asking, and uses it as any tool

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Claude should check what it changed in a web app by itself, as it does in Claude Desktop
([#2371](https://github.com/snuffish-labs/moonvane/issues/2371)). The app shows in a sealed view
([2384](2384-the-running-app-shows-in-a-sealed-view.md)). What Claude does there reaches the app's own server, its data
and whatever that server talks to: a click can send a refund.

## Decision

- **Looking asks nothing.** `look_at_app` reads the page, takes its picture and reads the console, the requests and what
  the servers wrote. Stopping a server that MoonVane started asks nothing either.
- **Using the page asks as any other tool does,** by the session's mode, with Always for later calls. The card lists each
  step in words. Main does a click or fills in a field only while the thing under that number still has the name the card
  showed. A reload among the steps gives everything a new number, so after one it goes by the name, if only one thing has it.
- **Starting a server asks with its command,** and Always covers that command alone. Main reads `.claude/launch.json`
  itself and refuses when the command there is another: a file that changed after you allowed it runs nothing.
- **Only addresses on this computer,** as for you.
- **It uses the page you see.** One page for each session, with a line that says what Claude does and a ring where.
- **It works while you do something else.** Keys and pictures reach a page out of sight; a mouse doesn't, so MoonVane
  clicks in the page itself, after checking that the thing shows and that nothing lies over it.
- **A coordinator and a session that only reads don't get the tools.**

What we didn't pick:

- **Asking before each look.** Claude would ask after each change, about a page on this computer that it could fetch with
  a command anyway.
- **Bringing the page into sight for a real mouse.** It would take the window from you while you write.
- **A browser MCP server.** It would open its own browser, without your sign-ins in the pane and out of your sight.

## Consequences

- What a page says is not from you, and can try to steer Claude. It can't go anywhere but this computer, and using the
  page still asks in the modes that ask.
- A page that only listens to a real mouse, such as a drawing one drags in, can't be used by Claude.
- A dialog of the page's own (`alert`, `confirm`) holds it up until you answer it.
