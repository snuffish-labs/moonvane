# NNNN. A server serves its own phone page, on a port that systemd holds

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

The page for your iPhone comes from MoonVane on your computer
([1651](1651-the-phone-page-comes-from-moonvane-over-tailscale.md)), so it is gone when that is closed. Sessions on your own
server go on then ([2869](2869-sessions-on-your-own-server.md)), and a question there can wait the whole night.

On your computer MoonVane asks Tailscale for the address itself. On a server the host runs as the user `moonvane`, and so does
what Claude runs in a session. Whoever gets what a phone sends has its secret, and can answer approvals with it. So neither the
port nor the address may be something that user can take.

Tailscale's own code (1.106.8, tried on 2027-01-01) lets any user of a computer read its state and where its address goes, and only
root, or a user that root named its operator, change them.

## Decision

- **The server has the same page,** made by the same code from what its sessions say. What a phone may do is the same too: answer
  once, take that back and write a message, never *Always* or trust.
- **systemd opens the port,** `127.0.0.1:47831`, as it opens the host's other sockets
  ([2871](2871-a-servers-sessions-go-on-with-nobody-there.md)). It keeps it while the host restarts, so nothing else ever gets it.
- **Root asks Tailscale for the address, once,** in the word `pair`, which you run in a terminal. The host only reads whether the
  address comes to it, and says so when it doesn't. Nobody is made Tailscale's operator.
- **Only the command gives a code.** It asks on the socket that the sessions can't open
  ([2883](2883-a-servers-command-has-a-socket-of-its-own.md)).
- **The phone hears at once, or after a minute while a MoonVane is connected.** The server can't see whether you sit at the
  computer, and what you answer there within the minute needs no notification.

Not chosen:

- **MoonVane on your computer passing the server's sessions on to the phone.** It wouldn't work with the computer closed.
- **A Unix socket in place of the port.** Tailscale can carry to one, but older ones can't, and systemd keeps a port as well.

## Consequences

- The host's user can still change the host's own files, as 2871 says, and `phones.json` is one of them. The secret keeps a session
  from using the port, not from that.
- A phone that is paired with both your computer and the server can hear of one question twice, since what the server's
  sessions ask is in Needs you on your computer too.
- `remove` takes the address back before it frees the port.
- A server that was set up before this gets the port with its next `update`.
