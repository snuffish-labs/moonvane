# 0056. One screen starts a session

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

There were three screens for one job. Home asked "What should Claude work on?" over a list of folders. The ⌘N sheet
asked for a project, a message, a mode and a model. A session started without a message then opened on a sky asking
"What's next in shop-web?". Snuffish asked for the sky to be the only one.

The sky belonged to a running session, so showing it on ⌘N would start a session in some folder before anyone had
picked one, and leave a row behind each time it was only looked at.

## Decision

The sky is home, and home is the only screen that starts a session. The old home and the ⌘N sheet are gone.

- **The session starts with its first message.** Until then the sky reads the folder itself (`folders:read`), and the
  folder, mode, model and Run as phases are in the message box, where a running session has its hints.
- **It opens in a folder.** The last shown session's, else the newest in the Claude Code history, so ⌘N and typing is
  enough. Only a clean install has to pick one.
- **Every way in ends here.** ⌘N, ⇧⌘N, ⌥⌘N, the row's menu, the palette and a dropped folder open home with the folder
  picked. A dropped folder or ⌥⌘N no longer starts a session at once.
- **Send is ↵,** as in a session. ⌘↵ was the old forms' key.

## Consequences

- ⌘N and ⇧⌘N do the same. Both stay, since both are in people's hands.
- ⌥⌘N takes a message more than before; it no longer leaves empty sessions.
- `/` lists no commands on home: the list comes from a running session. A command typed whole still runs.
- Context and Hand off show only once a session runs.
