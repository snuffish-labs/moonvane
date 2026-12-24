# Profile folder

Where MoonVane keeps what it writes for itself. Electron calls it `userData`.

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/MoonVane` |
| Linux | `~/.config/moonvane` (`$XDG_CONFIG_HOME/moonvane` when set; [decision 0006](../decisions/0006-linux-profile-folder.md)) |

The first launch after the rename moves Klådler's folder (`Klådler` on macOS, `kladler` on Linux) and, on macOS, its
logs folder to these names, when the new folder doesn't exist yet ([decision 0038](../decisions/0038-rename-to-moonvane.md)).
A move that fails stops the launch with a message, rather than starting on an empty profile.

Deleting the folder resets MoonVane. Claude Code's own files (`~/.claude`) and its session history are not in it.

`tests/docs/profile-reference.test.ts` fails when `src/main/main.ts` names a file or folder in the profile that this page
doesn't list, or one listed here is gone from it.

## Files

| Name | Holds | Written by |
| --- | --- | --- |
| `settings.json` | MoonVane's [settings](settings.md). | `src/shared/settings.ts`, in one rename on every change. |
| `keys.json` | Your key map: the keys that start the leader, hints and the command line ([decision 0022](../decisions/0022-key-map-file.md)). Optional; a key it leaves out keeps its default. Main reads it at launch and again whenever it is saved. | You, in an editor. |
| `open-sessions.json` | The sessions open at the last quit or crash: folder, Claude Code session, mode, model, the name the user gave, whether it is marked done, and when, if Claude's word made that mark, whether it is read-only, the pull request a review session is for (its organization, repository, id, title and source branch), or your own that the session works on, the commit of that branch its conversation knows and a push you haven't opened, and the handoff a session started from (its file, phase, size, the session that wrote it, and when) or the work item it started from (its organization, project, number and title), and, for a coordinator, the mode and model its sessions start with, and, for a session a coordinator started, that coordinator's place in the list, when it started and, until Claude Code has a conversation for it, its brief. For every session, how many turns it ran and the tokens they took. For a coordinator, how often MoonVane woke it and when you last looked at its conversation, and for a session a coordinator was told of, the name its links have for it. Beside them, the sidebar's workspaces: each row's panes, splits and tabs, naming sessions by their place in the list ([decision 0026](../decisions/0026-workspaces.md)). Launch brings them back. | `src/main/windows/workspace-store.ts`, on every change until `freezeForQuit`. |
| `coordinators.json` | By coordinator: what you typed to it for the work it has now, the work items home named in that, the words it noted from that and how each ended, and each message it sent a session with its time, session, summary and the word or standing rule it went under, when Claude got it, and when you took it back, whether the session was told and what it had done by then. Under `rules`, by the repository's path, the standing rules you typed ([decision 0079](../decisions/0079-standing-rules-are-yours-alone.md)). Mode 600 and in the clear ([decision 0078](../decisions/0078-a-coordinator-acts-only-under-your-word.md)). One that can't be read is set aside as `coordinators.broken.json`. | `src/main/coordinator/words.ts`, in one rename on every change. |
| `landing.json` | By coordinator: the order you set for pushing its sessions, by their links ([decision 0084](../decisions/0084-the-order-to-land-in-comes-from-git.md)). Optional; without it MoonVane's own order holds. | `src/main/coordinator/landing.ts`, in one rename when you move a session. |
| `needs-you-history.json` | Needs you's Earlier list: each question, approval and screen that left the queue, newest first, kept 30 days and at most 300. What it asked (an approval's tool, not its command), how it left, the answer in at most 200 characters, and the session's name, folder and Claude Code session. | `src/main/needs-you/needs-you.ts`, one write at a time. |
| `spend.json` | What each local day cost at API prices, kept for a week, for the usage popover. | `src/main/sessions/spend.ts`, one write at a time. |
| `claude-token.json` | The Claude subscription OAuth token, mode 600, encrypted with Electron's `safeStorage`. Refused without a keychain, never kept in the clear. | `src/main/settings/claude-token.ts`. |
| `devops.json` | The Azure DevOps sign-in, mode 600: a token and its organization, or the Azure CLI. A token is encrypted with Electron's `safeStorage`; without a keychain it is refused, not kept in the clear. | `packages/azure-devops/src/account.ts`. |
| `devops-work.json` | Your open work items, the current sprint of the team you follow and the last 50 items you opened or stopped on in a list that shows them beside it with what Claude last found of their acceptance criteria, and the states each of their types can go to, as last read, with the times and whose they are, mode 600 and in the clear ([decision 0059](../decisions/0059-devops-sends-only-from-a-sheet.md)), so a launch without network shows them. Deleted at Sign out and when someone else signs in. One that can't be read is set aside as `devops-work.broken.json`. | `packages/azure-devops/src/work-copy.ts`, one write at a time after each read. |
| `devops-mentions.json` | When MoonVane first read each organization's work item discussions (`since`): a mention of you written after that is new. Beside it, by organization, item and comment number, the new ones already told of (`told`) and those you said Not now to (`aside`), with whose they are. No text of them is kept. Someone else signing in starts it over. | `packages/azure-devops/src/mention-notes.ts`, one write at a time after a read that found a new one, and after Not now. |
| `devops-outbox.json` | The changes to work items you approved while offline, in the order they go out: each as its sheet showed it, with the item's number, title and revision as you saw them, and why it didn't go out if it was tried. Also whose they are, mode 600 and in the clear, as `devops-work.json` is. There only while something waits; deleted at Sign out and when someone else signs in. One that can't be read is set aside as `devops-outbox.json.corrupt`. | `packages/azure-devops/src/outbox.ts`, one write at a time. |
| `pull-comments.json` | The reviewers' comments you have seen on each of your own pull requests, so Needs you lists only new ones until you open the PR. | `packages/azure-devops/src/comments.ts`. |
| `pull-reviews.json` | Your vote and the source head on each pull request when the vote changed or you posted it here, so the inbox can say *updated*. | `packages/azure-devops/src/inbox.ts`. |
| `pull-viewed.json` | The files you marked viewed in each open pull request, each with the version you saw, so a file that changed since counts as not viewed. | `packages/azure-devops/src/viewed.ts`. |
| `pull-follows.json` | The pull requests opened from sessions of a work item, with that item, and which of the two offers for each, to link it and to close its tasks, you sent or said Not now to. A pull request goes once it is abandoned, or merged and answered. | `src/main/pulls/follows.ts`, when a sync finds one and when you answer. |
| `pull-list.json` | The last good list of pull requests, mode 600, so the inbox shows it at launch while a new one is read. Titles, names, descriptions and your unanswered comments are in it. Signing out of Azure DevOps removes it. | `packages/azure-devops/src/kept-inbox.ts`. |
| `pull-ends.json` | How each pull request you had a review session for ended, completed or abandoned, so History says it. | `packages/azure-devops/src/ends.ts`. |
| `first-reads.json` | Claude's first read of each pull request, by head. | `packages/azure-devops/src/first-reads.ts`. |
| `plans.json` | Each plan run as phases: its plan file, its folder and the Claude Code session that ran each phase, so a session that comes back after a launch finds its plan again, and the handoff each phase wrote with the tokens it used, and whether the phase ended (ticked, or said done by Claude), so a handoff written before that goes on with the same phase, and the order the phases ran in, so a session that ran several goes on with its last. | `src/main/plans/plans.ts`, in one rename once a phase's session is known, when it writes a handoff and when it ends. |
| `pull-blobs` | A git repository of the blobs that pull request diffs need. | Core's `diff.ts`, from `packages/azure-devops/src/diff.ts`. |
| `pull-clones` | One git repository per teammate's repository, with a detached worktree per pull request ([decision 0012](../decisions/0012-pr-clones.md)), and for your own pull request a worktree on its branch that fix sessions commit in (`<repository>-fix-<id>`, [decision 0023](../decisions/0023-fixes-on-your-own-pr.md)). | `packages/azure-devops/src/pull-clones.ts`. |
| `worktrees` | The worktrees of the sessions a coordinator started, each on a new branch of your own repository: `<repository folder name>-<8 hex of its path's SHA-256>/<branch>`, with each `/` in the branch as `-` ([decision 0072](../decisions/0072-worktrees-for-a-coordinators-sessions.md)). Nothing removes one by itself. | `src/main/coordinator/worktrees.ts`. |
| `feedback` | Send feedback's reports, one folder each ([decision 0014](../decisions/0014-feedback-goes-to-a-folder-and-an-issue.md)). | `src/main/feedback/feedback.ts`. |
| `logs` | MoonVane's log files, on Linux ([decision 0005](../decisions/0005-own-log-files.md)). On macOS they are in `~/Library/Logs/MoonVane`. | `src/main/app/log.ts`. |

The rest of the folder is Chromium's own state for MoonVane's pages: local storage (drafts, how the pull requests are listed, and the session shown last),
cookies and caches.
