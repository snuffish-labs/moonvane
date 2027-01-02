# Settings

MoonVane's own settings, kept in `settings.json` in its [profile folder](profile.md). Claude Code's settings stay in
Claude Code's files; Settings shows some of them too, listed at the end. `src/shared/settings.ts` reads and checks
the file (`readSettings`), writes it in one rename (`writeSettings`) and checks each change the window sends
(`changeOf`). A key that is missing takes its default; a value that isn't allowed stops the read with an error, which
the window shows while the defaults hold.

`tests/docs/settings-reference.test.ts` fails when a key in `DEFAULT_SETTINGS` is missing here, one here is gone from it,
or a default here differs from the code's.

## Appearance

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `theme` | `system`, `mocha`, `latte` | `"system"` | Sets `nativeTheme.themeSource`, so every window, pane and DSL surface follows it. The main window's light or dark switch saves here too. |
| `textSize` | `small`, `default`, `large`, or a whole percent from 75 to 150 | `"default"` | A zoom factor on every window, set as each page loads, so the chat, panes and DSL surfaces scale together. ⌘+ and ⌘− (Ctrl elsewhere) step it by 10. |
| `dockIcon` | `auto`, `mocha`, `latte` | `"auto"` | The Dock icon's look: Auto matches the theme showing. On Linux, the icon in the dock or taskbar. |
| `workingSpinner` | `orbit`, `turn`, `twinkle`, `arc`, `still` | `"orbit"` | How a working session's Crescent Vane moves; the page sets it as `data-working-spinner` on its root. |
| `reduceMotion` | `system`, `on` | `"system"` | On makes `prefers-reduced-motion: reduce` true in every window through Chromium's media emulation. |
| `density` | `comfortable`, `compact` | `"comfortable"` | Compact sets `--density` to `--density-compact` for fine pointers, so every `--space-*` shrinks together; controls stay 28px (36px under a coarse pointer). |
| `codeFont` | `jetbrains-mono`, `system` | `"jetbrains-mono"` | System sets `--font-mono` to the system's monospace font. |
| `accent` | `mauve`, `pink`, `blue`, `teal`, `green`, `peach`, `red` | `"mauve"` | Maps the brand roles onto that accent's tokens. |

`density`, `codeFont` and `accent` are one style main puts into every window after each load (`lookCss`).

## Code and diffs

The main window reads these through `onCodeLook` and gets them again after each change. The size, a row's height and the
tab width go on its page as `--code-size`, `--diff-row` and `--tab-width` (`src/renderer/review/code-look.ts`).

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `diffLayout` | `unified`, `split` | `"unified"` | How a review's diffs open. Its own Unified and Split go before it, there, until the review closes. |
| `codeSize` | `12`, `13`, `14`, `16` | `13` | The size of the code in diffs, in px, with a peek's one step under it, with rows of 18, 20, 22 or 24px. `textSize` scales it with the rest. |
| `wrapLines` | `true`, `false` | `true` | Long lines in a unified diff wrap, or scroll sideways; W or Wrap switches one file. Split and a walkthrough's steps always wrap. |
| `tabWidth` | `2`, `4`, `8` | `8` | How many columns a tab takes in diffs and in a peek, their indent guides included. |

## General and History

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `openAt` | `home`, `last`, `needs-you` | `"last"` | What the window shows at launch. `last` finds the session by the folder kept in the page's `kladler.lastShown`. |
| `tourMarks` | `true`, `false` | `true` | The Tour marks the features you haven't tried and those that are new. Off, MoonVane notices nothing, removes [`tour.json`](profile.md) and the list has no marks. |
| `archivedSessions` | Claude Code session ids | `[]` | Sessions History hides until they are restored; their transcripts stay. |

Launch at login is kept by the system, not in this file: Electron's login item on macOS, and an XDG autostart entry
(`~/.config/autostart/kladler.desktop`) on Linux.

## Sessions

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `phaseEnd` | `auto`, `ask`, `off` | `"auto"` | What happens when a plan's phase is done: start the next phase on its own, ask each time, or nothing. Start on its own writes the handoff and starts the next phase from it, with Stop and Edit on its banner; Ask opens the handoff sheet; Off leaves only the Phase done card. |
| `handoffAt` | `50`, `60`, `70` | `60` | How full a plan session's context gets, in percent, before the plan strip's meter turns peach. A handoff written then, mid-phase, lists the phase's open checkboxes first in its next steps, and the next session goes on with that phase. |
| `coordinatorSessions` | `1`, `2`, `3`, `4`, `5`, `6` | `3` | How many of the sessions a coordinator started run at a time. One marked done doesn't count. A session started beyond that waits in a queue until one of the others is done or archived ([decision 0087](../decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| `coordinatorTurns` | `20`, `40`, `60`, `80`, `100` | `40` | After how many turns of a session the coordinator that started it can't write to it any more. The session goes on, and you can still write to it ([decision 0087](../decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| `coordinatorDollars` | `10`, `20`, `30`, `50`, `100` | `30` | What a coordinator and its sessions may cost in a day, in dollars at API prices. From then on no new session of its starts and MoonVane doesn't wake it until midnight, or until you raise the number. The running ones go on, and what you write to the coordinator still gets its turn ([decision 0087](../decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| `coordinatorShare` | `50`, `60`, `70`, `80`, `90` | `80` | The share of the plan's 5-hour window, in percent, from which on no new session of a coordinator's starts: one you start then waits until the window resets. The running ones go on. Raise for today, under a coordinator's turn, lifts it to 90 until midnight ([decision 0087](../decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| `codeDrawings` | `true`, `false` | `false` | Claude may put a [drawing with code](dsl-surfaces.md#drawings-with-code) on a surface, sealed off from the window ([decision 0095](../decisions/0095-drawings-with-code-run-sealed.md)). Off stops every one at once and refuses a new one; Claude hears of them in the sessions started while it is on. |
| `untoldTemplates` | list of template files, by path | `[]` | The surface templates Claude isn't told of, each by its real path, with links followed: a project's by its file in the repository's `.moonvane/surfaces/`, one of your own by its file in the profile's [`library`](profile.md). A session's prompt lists every other one, and one in a worktree MoonVane made goes by its repository's. Set from the window with `templates.tell`; a rename, a move or a delete there keeps it in step. A session that runs keeps the list it started with ([decision 2793](../decisions/2793-your-own-templates-are-in-the-profile.md)). |
| `templatesTold` | `all`, `chosen`, `none` | `"chosen"` | Which surface templates a new session's prompt lists. `chosen`: all but `untoldTemplates`. `all`: every one, whatever `untoldTemplates` holds. `none`: no template on either shelf, and Claude gets no `surface_template` tool; a project's tokens and macros are still listed and still work. Main gives the session host the choice as its flags (`templateArgs`). |
| `templatesToldMost` | `10`, `20`, `40` | `20` | The most templates a new session's prompt lists, for both shelves together (`--templates-most`). With more than that, the ones you used last get the room, the last used first, and then the rest in their order: the project's before your own, each shelf by file name. |
| `offerToSaveTemplate` | `true`, `false` | `true` | A new session's prompt has one more sentence (`--offer-save-template`): when Claude draws the same kind of surface a third time in a session, it may say once that the surface can be saved as a template. |
| `templatesOnNewSession` | `true`, `false` | `true` | Starting a new session offers your templates to start it from. Only the window reads it. |

Handoffs are always saved in the repository's `docs/handoffs/`, which git ignores
([decision 0017](../decisions/0017-handoffs-between-phases.md)); no setting changes that.

## Needs you & alerts

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `notifications` | `true`, `false` | `true` | A card that opens while the window is out of sight shows as a notification. |
| `finishNotices` | `true`, `false` | `false` | A turn that ends while no window of MoonVane has the focus shows as a notification with the session's name, whatever `notifications` says. A click opens the session. Quiet hours hold it back, and neither a turn nobody asked for nor a coordinator's session shows one. |
| `dockBadge` | `true`, `false` | `true` | The waiting count on the app icon: the cards, and new reviewer comments on your own pull requests. |
| `statusRing` | `true`, `false` | `true` | The Crescent Vane in the menu bar; main makes or removes it as this changes. |
| `dockBounce` | `never`, `once`, `until-seen` | `"once"` | How the Dock bounces when the queue fills while the window is out of sight. Until seen is a critical bounce, kept up until the app is activated. |
| `countScreens` | `true`, `false` | `true` | A surface that waits for the user's pick counts in Needs you, its badge and its alerts. |
| `countComments` | `true`, `false` | `true` | New reviewer comments on your own Azure DevOps pull requests reach Needs you, its badge and its alerts. |
| `countMentions` | `true`, `false` | `true` | New mentions of you on work items, and in issues and pull requests on GitHub, reach them. Off, they stay in Work's *Threads*. |
| `countBuilds` | `true`, `false` | `true` | Failed builds and GitHub Actions runs on your branches reach them. Off, they stay in Work. |
| `queueOrder` | `least-sure`, `oldest` | `"least-sure"` | How Needs you sorts: least sure first, then oldest, or oldest first. |
| `sound` | `off`, `chime` | `"off"` | A soft chime when a card starts waiting, or when a turn finishes if `finishNotices` is on, while MoonVane is out of sight. |
| `quietHours` | `off`, `21:00-07:00`, `22:00-08:00`, `23:00-07:00` | `"off"` | A nightly span, local time, when a new card only updates the badge: no bounce, notification or sound. |
| `undoWindow` | `0`, `5`, `8`, `15` | `8` | The most seconds an answer from Needs you waits in main's outbox, where Undo can take it back. One given in the window goes at your next press or click there, if that comes first; 0 sends at once. |
| `usageWarning` | `50`, `80`, `90`, or `null` | `80` | The use of a plan window, in percent, at which its meter turns amber; `null` warns only when the plan does. |

## Keyboard

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `systemJump` | `true`, `false` | `true` | ⌥⌘J (Ctrl+Alt+J), or the key that [`window.nextCardAnywhere`](keys.md#rebinding) has, brings MoonVane forward on the next waiting card from any app. Main registers or lets go of the global shortcut as this changes. |

The window's own keys are on the [keyboard shortcuts](keys.md) page.

## Vim

The main window reads these through `onVimKeys` and gets them again after each change.

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `vimKeys` | `true`, `false` | `true` | Space, f, :, j/k and gg/G act where you aren't typing ([decision 0016](../decisions/0016-vim-style-keys.md)). Off leaves the ⌘ keys, the arrows and Esc, and hides the mode chip. |
| `modeChip` | `true`, `false` | `true` | The status bar's NORMAL, INSERT, VISUAL, SPACE, HINTS, HELP or COMMAND chip. |
| `leaveField` | `esc`, `jk`, `jj`, `ctrl-[` | `"esc"` | The second way out of a text field besides Esc, with Vim keys on: j then k, or j twice, within 300 ms (the j is taken back out of the text), or Ctrl-[. |
| `leaderPause` | `0`, `200`, `400` | `400` | How long, in ms, Space waits before its panel shows what comes next; `0` shows it at once. A key typed sooner acts without the panel. |
| `hlPanes` | `after-space`, `always` | `"after-space"` | Where h and l move focus a pane left or right: only after Space, or also bare where keys act, outside a text field or sheet. A view that uses the key itself keeps it. |
| `hintLetters` | `home-row`, `alphabet` | `"home-row"` | The order hints hand letters out in: a s d f g h j k l first, or a to z. |
| `listWrap` | `true`, `false` | `false` | j (or ↓) on the last row of the sidebar, History or Pull requests goes to the first, and k (or ↑) on the first to the last; ↑ and ↓ in the command line's list do the same. |

The keys you change in Settings › Keyboard, and the Leader key, Command line and Hint key rows of Settings › Vim, are kept
in `keys.json`, not here: see [keyboard shortcuts](keys.md#rebinding) and the [profile folder](profile.md).

## Permissions and accounts

| Key | Values | Default | Does |
| --- | --- | --- | --- |
| `trustedFolders` | folder path, or the repository of your own pull requests (`pull-requests/…`), to the fingerprint of its project settings | `{}` | Folders trusted for good from the trust card ([decision 0011](../decisions/0011-remembered-trust.md)). A folder whose first template MoonVane saved has two, with a space between: from before the save and since ([decision 2933](../decisions/2933-trust-holds-over-the-first-template-moonvane-saves.md)). A session skips the card while a fingerprint matches, also in a worktree MoonVane made of the folder ([decision 0072](../decisions/0072-worktrees-for-a-coordinators-sessions.md)). What such a worktree's card remembered is under `worktrees-of/` and the repository's folder, and holds for that folder and its worktrees ([decision 2450](../decisions/2450-a-worktrees-remember-holds-for-its-repository.md)). One of your pull requests goes by its repository. The window can only forget one (`forgetFolder`). |
| `readCode` | `true`, `false` | `true` | Claude reads the code of pull requests that wait on you, in MoonVane's own clone. |
| `phone` | `true`, `false` | `false` | Phones you paired reach MoonVane over Tailscale ([decision 1651](../decisions/1651-the-phone-page-comes-from-moonvane-over-tailscale.md)). While it is off, MoonVane opens no port and has no address there. |
| `phoneAwake` | `true`, `false` | `false` | While `phone` is on and a session works or waits for you, main keeps the computer from sleeping. The screen may turn off, and closing the lid still puts it to sleep. |
| `readDiscussions` | `true`, `false` | `true` | A session started from a work item or an issue gets the discussion under it, and Claude may draft your replies and sum up long discussions. |
| `followPulls` | `true`, `false` | `true` | A session started from a work item offers to link its pull request and move its tasks, when the pull request opens and when it is merged. |
| `neverRead` | `organization/repository id` to the repository's name | `{}` | Azure DevOps repositories Claude never reads. The window takes one off with `readAgain`. |
| `gitHub` | `true`, `false` | `false` | MoonVane uses the GitHub CLI's sign-in ([decision 2054](../decisions/2054-github-is-a-second-source.md)). Set with **Use the GitHub CLI** and **Stop using it** in Settings › Accounts. |
| `claudeLogin` | `true`, `false` | `false` | Sessions sign in with the login Claude Code keeps itself, not with MoonVane's token ([decision 2408](../decisions/2408-a-session-can-use-claude-codes-own-login.md)). Your claude.ai connectors come with it. A session that runs keeps what it started with. |
| `defaultProvider` | `claude`, `antigravity` | `"claude"` | The AI provider new sessions and read-only background asks (PR first reads, handoffs, plan drafts) start with unless a session picks another. Picked in Settings › Accounts and Guided start. |
| `trackedRepositories` | GitHub's number for a repository to its `owner/name` when you ticked it | `{}` | The GitHub repositories you track ([decision 2057](../decisions/2057-both-places-share-one-list.md)). Only those are read, also after one is renamed. Ticked in Settings › Accounts. |
| `itemFolders` | `organization/project`, or `owner/repository/repository` for an issue on GitHub, to folder path | `{}` | The folder that sessions from a project's work items start in: the one you last started one in. |
| `newWorktreeIn` | list of repository folders | `[]` | The repositories whose sessions from New session start in a new worktree unless you pick another place, and those that fix a failed build ([decision 1601](../decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md)). Set by **Always start in a new worktree** in Settings › Projects. |
| `repoCheckouts` | `organization/repository id` to local checkout folder path | `{}` | Local checkout folders for Azure DevOps repositories, so pull request file paths open in Antigravity ([decision 0025](../decisions/0025-open-files-in-antigravity.md)). Picked in Settings › Accounts and cleared with `clearRepoCheckout`. |
| `team` | `organization`, `projectId`, `project`, `id` and `name` of a team, or `null` | `null` | The Azure DevOps team whose sprint you follow. Picked in Settings › Accounts. |
| `sprintLooks` | `organization/team id` to `mode` (`items` or `board`), `group` (`progress`, `person`, `epic` or `type`), `boardGroup` (`item`, `person` or `nothing`), `mine`, `done` and `bugsOnly` | `{}` | How each team's sprints show. Picked in Work, with List or Board over a sprint (B) and in its View menu (V). |
| `serverAddress` | One word, as you write it after `ssh`: `sam@north.example.com`, or a name from your SSH settings | `null` | The server of your own whose sessions show among yours. It runs [`moonvane --remote-control`](server-command.md). |
| `keptItems` | `organization/item number` to when the item had last changed | `{}` | Old work items you said are still yours. Each stays out of *Untouched for over a month* until it changes. Kept in Work, on My work (Y). |

The Azure DevOps sign-in is kept in `devops.json`, and what you pressed Always for on approval cards in `always.json`, not here; see the [profile folder](profile.md).

## Claude Code's settings in the window

The Sessions, Permissions and Projects sections also show Claude Code's own settings; under Sessions those rows carry a
`~/.claude` chip. MoonVane reads them each time
and writes them in place, keeping every other key and the file's mode, and never over a file that doesn't parse.

| File | Keys | Changed from Settings |
| --- | --- | --- |
| `~/.claude/settings.json` | `model`, `permissions.defaultMode` | Yes. `bypassPermissions` is never offered or accepted. |
| `~/.claude/settings.json` | `modelSettings.<model>.effortLevel`, for the model the default stands for today | Yes: `low`, `medium`, `high` or `xhigh`, of those the model takes. Each model keeps its own. `ANTHROPIC_MODEL` goes before the file's model, and `CLAUDE_CODE_EFFORT_LEVEL` before any effort. Claude Code's default also removes the file's one `effortLevel` when an older model takes it. |
| `~/.claude/settings.json` | `permissions.allow`, `ask`, `deny` | Remove only, one exact rule. Nothing adds a rule: Always on an approval card, and what you add beside it in Settings, are kept by MoonVane, in `always.json`. |
| A project's `.claude/settings.local.json`, then `.claude/settings.json` | `model`, `permissions.defaultMode` | Yes, in `settings.local.json` only, and only for a folder on the Projects list. |
