# 2920. Settings shows the server's own view, over SSH in a terminal

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Settings › Your server says how the server is, and has it do what MoonVane can ask of its host (SV8). The rest needs a
terminal there: signing in asks you to open a page or copy a code, an update and the logs may ask for your password,
and a clone is an address you write. `moonvane --remote-control` has all of that in its full-screen view already.
Snuffish picked that view as the other half of the page (boards `SV-server` and `SV-view`,
[2907](2907-a-pick-can-be-a-mix.md)).

## Decision

- **The same view, not a second one.** The page opens a terminal with `ssh -t` to the server's address, and the server
  draws. A button opens the view on its word (`moonvane --remote-control view clone`), and then it is the view you have
  on the server.
- **SSH asks you there.** The line that MoonVane keeps to the server asks nothing
  ([2905](2905-a-servers-sessions-are-a-list-of-their-own.md)). In this terminal SSH and `sudo` can ask for a password,
  and what you type goes to them and isn't kept.
- **The page names a word and nothing else.** Main has the list of the words that Settings has a button for, and makes
  the command and the address itself. So a page that went wrong can open the view, but can't run a command of its own
  there.
- **There is one.** A button ends the view before it and opens its own, but one that updates the server stays until
  that is over: cut off halfway, the server could be left without a MoonVane.
- **⇧⇥ goes back to the settings.** ⇥ turns to the view, and in it ⇥ completes a word as on the server.
- **Its colours are the theme's.** Over SSH the view draws in the 256 colours, and the page gives the ten it uses a
  role each.

Not chosen:

- **Buttons and fields in MoonVane for each of these.** Each sign-in is a tool of its own that asks in its own way, and
  a password for the server would pass through the window.
- **A terminal with a shell on the server.** It can do more than the page is for, and you have one already.

## Consequences

- What the view learns on the server is in MoonVane too, without another page to build.
- A server whose MoonVane is older opens the view on no word. Its page then only has *Open its view*.
- An update that you type in the view yourself isn't kept from a button that opens another.
