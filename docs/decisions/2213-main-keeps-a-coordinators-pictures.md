# 2213. Main keeps a coordinator's pictures, and the coordinator names them by number

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A coordinator saw the pictures in your messages and its sessions didn't, so a brief could only describe them
([#2158](https://github.com/snuffish-labs/moonvane/issues/2158)). Snuffish picked from three drawn directions that the
coordinator says which session gets which, on that session's row in the proposal. A coordinator has no tool for files
([decision 0071](0071-a-coordinator-is-a-session-without-file-tools.md)), so it can't hand over the picture itself.

## Decision

**Main numbers each picture you send a coordinator and keeps it in the profile. The coordinator names numbers in
`start_sessions`, and main puts the picture in the session's first message.**

- The numbers count on through the coordinator's whole life and are never used again. So "image 1" means one picture,
  whichever message it came with, also after a restart.
- Main tells the coordinator the numbers with each message, and refuses a proposal with a number there isn't.
- The files stay until the coordinator is archived and none of its sessions waits for one.

What was turned down:

- **Numbers that start again with each message.** A proposal can come many messages later, and would name the wrong one.
- **The pictures in memory alone.** A proposal, and a session in the queue, outlive a restart and would lose theirs.
- **Reading them from the conversation Claude Code keeps.** A compacted or rewound conversation may no longer have them.

## Consequences

- Pictures lie unencrypted in the profile for as long as the coordinator does, as they already do in Claude Code's own
  files.
- A message sent into a running turn has no hook, so its numbers come with the next message.
