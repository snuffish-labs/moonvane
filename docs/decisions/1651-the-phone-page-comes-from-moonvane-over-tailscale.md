# 1651. The phone page comes from MoonVane itself, over Tailscale

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Snuffish wants to see sessions, answer Needs you and write to a session from an iPhone (2026-12-24). Claude Code, git and
the folders can't run there, so the sessions stay in MoonVane on the computer. Today nothing in MoonVane listens on the
network. Whoever can answer an approval can run commands on the computer, so the way in matters more than the page.

What we found on 2026-12-24:

- **Claude's own iOS app can't show MoonVane's sessions in a way to build on.** Remote Control [doesn't take a token from
  `claude setup-token`](https://code.claude.com/docs/en/remote-control), which is what MoonVane keeps. The Agent SDK's
  `/bridge` is marked alpha and wants a claude.ai login's token, which [1546](1546-cloud-sessions-show-their-state-from-github.md)
  rules out.
- **A web app on the Home Screen gets notifications** without an Apple developer account or a server of ours: MoonVane
  [sends them to Apple itself](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers).
- **[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)** gives a port on the computer an HTTPS address
  that only your own devices reach. It names the person in a header, which anything on the computer can fake by asking the
  port directly.

## Decision

**MoonVane serves a small web app to phones you paired, on `127.0.0.1`, and Tailscale Serve carries it to them.** Snuffish
picked this over a native app, which costs 99 USD a year and needs a Mac to build, and over not building it.

- **Off by default.** While it is off, nothing listens.
- **It listens on `127.0.0.1` only,** never on the network.
- **MoonVane checks a secret of its own on every request,** and never goes by Tailscale's headers. A session's Bash can
  reach the port too, and must not be able to answer its own approval.
- **Pairing starts with a press in MoonVane's window.** The code works once and runs out after two minutes. The phone gets
  a secret of its own for it, and MoonVane keeps only the secret's hash.
- **You can remove a phone,** and it can do nothing more from that moment.
- **A phone can do less than the window.** It can't answer *Always* or trust a folder, since those last longer than one
  answer. Main refuses them, whatever the page sends.
- **A notification names the session,** and never the command or the question.

## Consequences

- Both devices need Tailscale. iOS runs [one VPN at a time](https://tailscale.com/docs/reference/faq/other-vpns), so it
  can't be on beside another one.
- The computer's name [becomes public](https://tailscale.com/docs/how-to/set-up-https-certificates) with its certificate,
  and Tailscale's free plan is for non-commercial use. The guide says both.
- A computer that sleeps answers nothing. The page says when it last heard from MoonVane.
- Safari's notifications have no buttons, so an answer means opening the page. A native app could add them later over the
  same connection.
- A program that runs as you can still change MoonVane's own files, as it can today. The secret keeps a session from using
  the port, not from that.
