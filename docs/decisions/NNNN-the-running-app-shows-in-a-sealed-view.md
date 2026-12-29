# NNNN. The running app shows in a sealed view with a proxy of its own

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Snuffish wants to leave Claude Desktop, whose Code tab starts a project's server, shows the app and lets Claude use it
([#2367](https://github.com/snuffish-labs/moonvane/issues/2367)). A page of someone's app is code that MoonVane didn't
write. MoonVane's windows have no network at all ([0095](0095-drawings-with-code-run-sealed.md)), by a rule that holds
for the whole app, so such a page couldn't load either.

Tried in Electron 45, before anything was built ([#2368](https://github.com/snuffish-labs/moonvane/issues/2368)).

## Decision

- **A `WebContentsView` for each session,** with a session and storage apart from the window's, no preload, no
  permissions and no downloads.
- **Its network goes through a proxy in main.** The rule that nothing resolves stays. It gets one exception, the proxy's
  name, which is random at each launch, so a page of the window's can't use it to reach a port on this computer. The
  proxy listens on 127.0.0.1 and wants a password that only main has.
- **It goes only to addresses on this computer,** by name: `localhost`, `*.localhost`, `127.*` and `::1`. A link, a
  redirect or a new window to anywhere else is refused, and the page's address line says so. What the page loads, such as
  a font or an API, can come from anywhere, as in a browser.
- **The same file as Claude Desktop:** `.claude/launch.json`. A folder it runs in has to be in the project.
- **You start a server, by its name.** The window's page never sends a command, and reading the file runs nothing.
- **A server ends with its session,** with every process it started.
- **Another port only where it surely works.** Two sessions of one project want the same port. MoonVane picks another when
  the port is an argument it can change, or the file says `"autoPort": true`, and otherwise says what to add. Claude
  Desktop moves more of them, but a Vite that ignores `PORT` would then be waited for at an address it isn't at.

What we didn't pick:

- **A frame in the window's page.** It would need the window's session to have a network.
- **`<webview>`.** What Claude typed in the app landed in the window's own message box.
- **Lifting the network rule for the whole app** and trusting each page's content policy. Two ways out don't pass it.

## Consequences

- The view lies over everything in the window. While a menu or a dialog is there, the window shows a picture of the page
  and hides the view.
- One storage for every project, as a browser has: two apps on `localhost` share cookies.
- On a computer that reaches the internet only through a system proxy, what a page loads from outside fails, since
  `PaneProxy` connects by itself.
- An app that signs you in at another site can't do it in the pane yet.
