# 2960. When a server itself needs you on your iPhone

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

A server runs with nobody at its computer, and your iPhone already reaches its sessions
([2923](2923-a-server-serves-its-own-phone-page.md)). Three things can go wrong on the server itself: the disk fills up,
Claude's sign-in runs out, or systemd starts MoonVane again after a crash. On 2027-01-01 Snuffish picked direction *A ·
It asks like a session* ([#2866](https://github.com/snuffish-labs/moonvane/issues/2866), boards `SV-phone-list` and
`SV-phone-card`): the server has a row of its own on top of Needs you, opens a read-only page with **Put it away**, and
notifies `<server> needs you`. The picked drawing leaves open how little disk counts as nearly full, how often the server
checks, whether an alert you put away comes back if things get worse, whether ended worktrees are measured, and when the
notification goes out.

## Decision

- **Below 5 GB free counts as nearly full** (`DISK_LOW_BYTES = 5e9` in `src/server/server-alerts.ts`), the same threshold
  `check` uses in `src/server/look-after.ts`. The alert clears by itself once free space is back at 5 GB or more. Only
  while free space is below 5 GB does the server measure the worktrees of sessions that have ended under
  `sessions/worktrees` (`du -sk`); it includes that figure on the page when it is at least 1 GB.
- **The server checks on start, on first pairing, and every 5 minutes** (`ALERT_CHECK_MS = 5 * 60_000`) from
  `ServerControl.eachMinute` through `PhoneSide.tick`. While no phone is paired, it runs no checks.
- **Putting an alert away is kept in `phone-alerts.json`, and an alert comes back if it gets worse or happens again.**
  - Disk: comes back if free space falls to half or less of what it was when you put it away, or after room recovers to
    5 GB or more and falls below 5 GB again.
  - Claude sign-in: comes back only after Claude signs back in (`state === "in"`) and signs out again (`state === "out"`).
    Transient check errors neither raise nor clear the alert.
  - Restart: remembers systemd's `NRestarts` when you put it away, comes back if `NRestarts` rises further, and resets
    when `NRestarts` returns to 0 after a clean start.
- **Server alerts notify at once,** without the one-minute delay used for session cards while MoonVane is connected.
  Server alerts don't show in MoonVane's Needs you, so waiting a minute for you to answer them there has no effect.
- **Two toggles under `alerts` in `sessions.json`** (`sessions` and `server`, both `on` by default) turn session and
  server phone notifications on or off separately, through `moonvane --remote-control alerts` and *Alerts on your phone*
  in Settings of the server's view (`SV-settings`).
- **Server pairing text uses a response header.** `PhoneDoor` sends `X-MoonVane-Server: 1` on `401` replies when started
  with `from: "server"`, so the shared phone page shows server pairing instructions without leaking the server's name or
  splitting the bundle.

Not chosen:

- **Checking every minute or polling `du` when disk is healthy.** `claude auth status` and `systemctl show` spawn
  processes, and `du` walks worktrees; 5 minutes keeps the server quiet while still alerting soon after a problem starts.
- **Bringing a dismissed disk alert back on every small drop.** A session writing a few megabytes of logs would notify
  again right after you put the alert away; halving the remaining room catches real deterioration without nagging.
- **Putting server alerts in MoonVane's desktop Needs you queue.** Settings › Your server already shows disk, accounts
  and restarts on desktop; the phone page is where you are when the computer is closed.

## Consequences

- A sudden disk fill, sign-out or restart shows on the phone within 5 minutes rather than within seconds.
- Putting a disk alert away at 4 GB stays quiet until 2 GB free (or until room is freed and fills again).
- The server's phone page and the desktop's phone page remain one bundle (`phone.html`).
