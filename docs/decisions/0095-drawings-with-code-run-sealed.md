# 0095. A drawing with code runs sealed off, behind a setting

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A `drawing` ([decision 0094](0094-drawings-are-checked-svg.md)) can't compute. A slider for a launch angle needs every
picture drawn beforehand, and a simulation can't be drawn at all. Claude writes those well as a small page of HTML, SVG
and script ([#1481](https://github.com/snuffish-labs/moonvane/issues/1481)).

[Decision 0033](0033-agui-dsl-surfaces.md) took raw HTML and scripts out of surfaces because they made a second kind of
interface beside the app's own. There is a second reason to be careful. What Claude writes can be steered by what it
read: a file, a web page, a pull request. Its commands ask for approval, and a script in the window doesn't. A drawing
with code must never be a way around that.

We ran a hostile page in the real app before deciding. `<iframe sandbox="allow-scripts">` with a strict content policy
stopped requests, navigation, popups, storage, the clipboard and the page around it. It didn't stop everything:

- **It could still send.** DNS prefetch and WebRTC follow no content policy, and both got out.
- **It took the keyboard.** A `focus()` in the frame moved typing out of the message box and into the drawing.
- **It could run forever.** An endless loop kept a core busy until the app closed, though the rest of the window worked.

## Decision

A surface gets a `sandbox` primitive whose body is a page Claude wrote. It holds to five rules, and a step in
[the plan](../design/plan.md) builds and tests each:

1. **A place of its own.** The page comes from its own scheme, so it has another origin and another process than the
   window, and a content policy that names no source outside itself.
2. **No network in the window.** The window loads only its own files, so all of it loses the network: no name or address
   resolves, and WebRTC sends no UDP, which is the part that never asks the resolver. It takes both: each alone leaked.
   Only Chromium's own download of spelling dictionaries, from Google's `gvt1.com`, still gets through.
3. **No way to MoonVane.** No access to the page around it, the preload bridge or Node, no web permission
   ([decision 0020](0020-screens-get-no-web-permissions.md)) and no link that opens on its own. It can say one thing: a
   named action with at most 2,000 characters, which the window checks and passes to Claude only when you have just
   pressed something there. Its mistakes go to you, and to Claude when you press Ask Claude to fix it: a drawing that
   could start Claude's turns would be a way in for whatever Claude read.
4. **No focus you didn't give.** The keyboard goes to a drawing when you press it or move into it with Tab, and Esc takes
   it back. Chromium holds it to that, but for five seconds after a press: a drawing can take the keyboard again then.
5. **An end.** Main stops a drawing that takes too much memory or keeps a core busy, and the tile says so.

- **It stays behind a setting, off,** until all five are in and the break-out suite runs in CI. Off means that Claude isn't
  told about `sandbox`, and that a surface with one is refused with words that say why. The step that ends the phase
  decides whether it is on from the start.
- **It is off from the start, also now that all five are in.** The suite runs on Linux, and nobody has yet tried the
  memory and processor limits or the keyboard rule on a Mac or on Windows. A drawing without code covers most pictures,
  so you turn this on when you want one that computes.
- **The rest of 0033 stands.** Everything else on a surface is a primitive MoonVane draws, and `drawing` is what Claude
  uses unless the picture has to compute.

## Consequences

- The window's isolation gets stricter for every view, and nothing in the window can ever load something from outside
  without a new decision. Main's own requests, such as Azure DevOps, are Node's and don't go through the window.
- The page's look is Claude's to get right. It gets the role tokens and fonts, but no check tells a good colour from a bad
  one, as there is for a `drawing`.
- A machine that reaches the internet only through a system proxy no longer downloads spelling dictionaries by itself,
  since the proxy's own name doesn't resolve either. The ones it has stay.
- Chromium decides part of this. An Electron update can open a leak, so the break-out suite runs on every pull request.
- We turned down a frame from `srcdoc`, which shares the window's process and policy, and a separate view laid over the
  window, which can't scroll with a surface. Claude's own Artifact tool isn't there in a session the Agent SDK runs.
