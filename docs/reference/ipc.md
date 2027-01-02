# IPC channels

Every channel between MoonVane's pages and the main process. The page reaches them only through the preload's bridge,
`window.moonvane` (`src/preload/preload.cts`, typed in `src/shared/ipc.ts`); main answers in `src/main/main.ts`. Anything that arrives is
checked there, once ([AGENTS.md](../../AGENTS.md#how-to-shape-code), *Parse at the edges*).

`tests/docs/ipc-reference.test.ts` fails when a channel in `src/preload/preload.cts` is missing here, or one here is gone from it,
and when a channel `src/main/main.ts` answers is missing here, or one the preload invokes or sends has no handler in main.

Kinds: **ask** is `invoke`, answered with a value or an error; **tell** is `send`, with no answer; **push** is main
sending to the page, which listens with `on`.

## Sessions

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `sessions:list` | ask | `sessions(fn)` | The sessions main runs, once, as `fn` subscribes. |
| `sessions:changed` | push | `sessions(fn)` | The list again after each change. |
| `session:start` | ask | `start(cwd, mode, model, item, coordinate, worktree, folders, worktreeBase?, provider?)` | Starts a session in a folder main handed out (picked, dropped, recent, from History, or a session's own); resolves with its id, and refuses any other folder. Optional `provider` (`"claude"` or `"antigravity"`) picks the AI backend for the session, defaulting to [`defaultProvider`](settings.md). With `coordinate` it resolves with the coordinator of the folder's repository, the one it has or a new one, and the sessions that starts from then on, its queued ones too, get the mode and model. It starts none for a teammate's pull request. With `worktree`, the first message, the session starts in a new worktree of the folder, on a branch named after that ([decision 1601](../decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md)); optional `worktreeBase` (`"head"` or `"default"`) picks whether the branch starts at the folder's HEAD or the repository's default branch; refused with why when there can't be one, and together with `coordinate`. The session works in `folders` too, each checked as `session:folders` does; refused with `coordinate`. |
| `session:early` | ask | `earlyStart.set(ask)` | Starts Claude Code for the session you are about to start on New session, in a folder main handed out, or sets another mode or model on the one that started. `null` ends it. `session:start` takes it over, and ends one it has no use for ([decision 2711](../decisions/2711-claude-code-starts-as-you-write.md)). Does nothing where no session may start, which `session:start` then says. |
| `session:early-changed` | push | `earlyStart.onChange(fn)` | That Claude Code starts, since when, that it is ready, and the slash commands and skills it offers once it has listed them; `null` once it is taken over or ended. |
| `session:stop` | ask | `stop(id)` | Stops a session's process. |
| `session:restart` | ask | `restart(id)` | Restarts it, resuming its Claude Code session. Answers whether it then gets its first message, which never reached it. |
| `session:conversation` | ask | `conversationOf(id)` | What was said in a session that can't start because its folder is gone, as Claude Code kept it, with its checklist and why that can't be shown, if it can't; empty for one without a conversation. |
| `session:output` | ask | `outputOf(id, call)` | All that one tool call in a session gave back, from what Claude Code kept: a long result reaches the chat with its middle left out. Null where Claude Code has no result of it. |
| `session:image` | ask | `imageOf(id, path)` | An image that Claude names in a session, read from this computer, with when it was last changed: a PNG, JPEG, GIF or WebP of at most 20 MB. An absolute path or one from `~/` may be anywhere, any other stays in the session's folder. Rejects with why it can't be shown. |
| `session:unsent` | ask | `unsentOf(id)` | What you wrote to a session that it hadn't been sent when MoonVane last closed, oldest first. |
| `session:keep-unsent` | ask | `keepUnsent(id, messages)` | What a session hasn't been sent now, for main to keep: the messages that wait for its turn to end, and what is left of those that came back as a draft. |
| `session:make-folder` | ask | `makeFolder(id)` | You pressed Make the folder again: puts back the worktree that was removed outside MoonVane, from its branch, and starts the session there. Rejects with why it can't. Only the window may ask it; no coordinator has a tool for it. |
| `session:rename` | ask | `rename(id, title)` | Names a session; the name wins over its own title. |
| `session:archive` | ask | `archive(id, goesOn?)` | Ends a session and takes it off the list (⌘⌫). Answers what became of the worktree MoonVane made for it: removed, with its branch's name, why it stays, or that something else had removed it; null for any other folder, and with `goesOn`, for Back to CLI, which leaves the folder alone. |
| `session:done` | ask | `markDone(id, done)` | Marks a session done or not done (⌘D); main keeps the mark across launches. |
| `session:look` | ask | `look(id)` | Says which session the page shows while it has the focus, or null for none; main counts what changes in a session's folder from when you stop looking at it ([decision 0066](../decisions/0066-looked-at-a-session.md)), and a push that waited for a review session's opening leaves Needs you. |
| `session:lands-on` | ask | `landOn(id, branch, to)` | Says where the work on `branch`, which session `id` is on, lands: a branch, or null when it isn't merged anywhere ([decision 2101](../decisions/2101-you-say-where-a-branch-lands.md)). Main keeps it for the branch and compares again. Rejects when the folder left `branch`, or there is no branch `to`. |
| `session:targets` | ask | `targetsOf(id)` | Every branch that work can land on: origin's as last fetched and your own, the one with the newest commit first. |
| `session:works-in` | ask | `worksIn(id)` | Where a coordinator works, for the strip over its view: for each of its folders the branch there, and what kind of place `origin` is (Azure DevOps, GitHub, else its host's name), or why git couldn't be read. |
| `coordinator:add-folder` | ask | `addFolder(id)` | Opens the system's folder picker, and has coordinator `id` work in the repository of the folder you pick too ([decision 0093](../decisions/0093-a-coordinator-works-in-several-repositories.md)). Rejects with why it can't: outside git, a submodule, a repository it works in already or that has a coordinator of its own, or a teammate's pull request. The page names no folder. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:limits` | ask | `limits(fn, onError)` | What coordinators' sessions are held to, once, as `fn` subscribes: how many run at a time, the turns after which a coordinator can't write to one, the dollars of a day and which coordinators have spent them, the share of the 5-hour window past which none starts, whether you raised that for today, and how full the window is once that is reached ([decision 0087](../decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| `coordinator:limits-changed` | push | `limits(fn, onError)` | The same again after each change. |
| `coordinator:raise` | ask | `raiseForToday()` | Lets coordinators' sessions start up to 90% of the 5-hour window until midnight. Only this page asks it; no tool of a coordinator's does. Rejects when that lets none start. |
| `coordinator:decided` | ask | `decided(fn, onError)` | What each coordinator sent its sessions without asking you, once, as `fn` subscribes: by the coordinator's link, oldest first, with your word and how a Take back went ([decision 0078](../decisions/0078-a-coordinator-acts-only-under-your-word.md)). |
| `coordinator:decided-changed` | push | `decided(fn, onError)` | The same again after each change. |
| `coordinator:take-back` | ask | `takeBack(decision, turn?)` | Takes one of those back. While its session works on the message it takes back nothing and answers with what the turn did so far; asked again with the turn's `since` and whether it is to `stop` or `finish`, it does, unless another turn runs by then. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:rules` | ask | `rules.on(id, fn, onError)` | What coordinator `id` may decide without you, once, as `fn` subscribes: your words for its work, and the standing rules of each repository it works in, with their folder and when each was used ([decision 0092](../decisions/0092-standing-rules-are-yours-alone.md)). |
| `coordinator:rules-changed` | push | `rules.on(id, fn, onError)` | The same again after each change, by the coordinator's session. |
| `coordinator:add-rule` | ask | `rules.add(id, folder, text)` | Adds a standing rule for the repository of `folder`, one of coordinator `id`'s. Rejects with why a text can't be one, and for any other folder. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:remove-rule` | ask | `rules.remove(id, folder, rule)` | Removes one of that repository's. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:landing` | ask | `landing.on(id, fn, onError)` | The orders the sessions of coordinator `id` land in, one for each folder it works in, once, as `fn` subscribes: each session's branch and why it stands there, and whether the order is yours ([decision 0084](../decisions/0084-the-order-to-land-in-comes-from-git.md)). Answers once git has worked the first one out. |
| `coordinator:landing-changed` | push | `landing.on(id, fn, onError)` | The same again after each change, by the coordinator's session. |
| `coordinator:move` | ask | `landing.move(id, session, by)` | Moves a session one place later (1) or earlier (-1), which makes the order yours. Rejects with why it couldn't be kept. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:leave-out` | ask | `landing.leaveOut(id, session, out)` | You unticked `session` on Landing (`out`), or ticked it again. Kept until you change it: nothing of it is pushed or opened meanwhile. Rejects with why it couldn't be kept, and while MoonVane pushes in that order. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:commit` | ask | `landing.commit(id, session, files)` | You pressed Commit on a row of Landing: commits all that isn't committed in the worktree of `session`, on its branch and under its name. `files` is how many the row had; main refuses another number, a session that works or waits, and an open merge conflict. Pushes nothing. |
| `coordinator:push` | ask | `landing.push(id, shown)` | You pressed Push in this order: pushes the branches of the sessions coordinator `id` has in `shown.folder` to `origin`, one after the other, and none of its other folders', and opens a draft pull request from each where that is on GitHub or in Azure DevOps and you are signed in. With `shown.ready` they are ready for review; main takes that only once the repository has refused a draft. `shown` is the folder, order, branches, commits and address the page had, whether it said that pull requests are opened, and which sessions it leaves out; main refuses when any differs, or when a session isn't done ([decision 0088](../decisions/0088-moonvane-pushes-on-your-press.md)). Resolves once all are there or one failed, which its row says. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:notes` | ask | `notes.on(id, fn, onError)` | The notes on each repository coordinator `id` works in, with its folder, once, as `fn` subscribes, read from their files as they are then: by subject, each with the session it came from and when, and the files that can't be read. |
| `coordinator:notes-changed` | push | `notes.on(id, fn, onError)` | The same again after each change of MoonVane's, by the coordinator's session. |
| `coordinator:add-note` | ask | `notes.add(id, folder, subject, text)` | Writes a note of yours on the repository of `folder`. Rejects with why it can't be one. |
| `coordinator:edit-note` | ask | `notes.edit(id, folder, note, text)` | Rewords one, and gives the id it then has. Rejects when its line has changed since. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:remove-note` | ask | `notes.remove(id, folder, note)` | Removes one. Only the window may ask it; no coordinator has a tool for it. |
| `session:folder` | ask | `folderOf(id)` | What an empty session shows of its folder: the branch, the uncommitted files, how many earlier sessions it has (not the archived ones or those open now), the last one's result and how it ended, and why git or the sessions couldn't be read. |
| `session:folders` | ask | `setFolders(id, folders)` | The folders the session works in beside its own from now on, in place of those before; Claude gets their files, not their settings ([decision 2412](../decisions/2412-another-folder-gives-its-files-not-its-settings.md)). Main refuses a new one that it didn't hand out or that holds a teammate's pull request, and any for a coordinator or a review. |
| `session:files` | ask | `filesOf(id)` | The files `@` finds in a session: those in its folder, then in each other folder it works in, by their paths from there. In a repository they are what git has or would take, elsewhere what isn't hidden, 20,000 at most and the nearest first. A folder that can't be read says why, and the others still have theirs. |
| `workspaces:list` | ask | `workspaces.on(fn)` | The sidebar's workspaces, once, as `fn` subscribes ([decision 0026](../decisions/0026-workspaces.md)). |
| `workspaces:changed` | push | `workspaces.on(fn)` | The workspaces again after each change. |
| `workspace:move` | ask | `workspaces.move(session, to)` | Moves a session onto a pane's side or middle, along a whole side of a workspace, or into a row of its own. |
| `workspace:activate` | ask | `workspaces.activate(session)` | Shows a session in its pane and focuses it in its workspace. |
| `workspace:pin` | ask | `workspaces.pin(session, on)` | Pins a session's workspace, or takes its pin off. |
| `workspace:order` | ask | `workspaces.order(rows)` | Puts the workspaces in the order you dragged them to, and the pinned ones' pins too. |
| `workspace:resize` | ask | `workspaces.resize(split, ratio)` | Sets a divider, kept between 15% and 85%. |
| `workspace:even` | ask | `workspaces.even(row)` | Gives every split in a workspace an even share. |
| `groups:list` | ask | `groups.on(fn)` | Your groups in the sidebar, in your order, once, as `fn` subscribes ([decision 2811](../decisions/2811-your-groups-stand-over-the-projects.md)). |
| `groups:changed` | push | `groups.on(fn)` | The groups again after each change, before the workspaces that name them. |
| `group:make` | ask | `groups.make(name, session)` | Makes a group after the others with a session's workspace in it, and answers with its id. |
| `group:rename` | ask | `groups.rename(id, name)` | Names a group. Main refuses a blank name. |
| `group:remove` | ask | `groups.remove(id)` | Takes a group away. The workspaces in it stay, in none. |
| `group:order` | ask | `groups.order(ids)` | Puts the groups in the order you moved them to. |
| `group:put` | ask | `groups.put(session, id)` | Puts a session's workspace in a group, or in none (null). |
| `session:connect` | tell | `connect(id)` | Asks for a message port to a session's process. |
| `session:port` | push | none | The port `session:connect` asked for, or none when main refused. The preload posts it to the page. |
| `folders:pick` | ask | `pickFolder()` | The system's folder picker. |
| `folders:read` | ask | `folderAt(cwd)` | What home shows of a folder before a session runs there, as `session:folder` answers, its repository's coordinator when it has one (the folder it works in there, the mode and model its sessions start with, and how many of them run), and what it says of a new worktree: `brings` (what git ignores there that `.worktreeinclude` names, so a copy goes along), `misses` (what git ignores there and the worktree wouldn't have) or `cant` (why there can't be one), `always` (the project's setting) and `beside` (the open sessions in the same checkout). It also says whether Run in cloud can start from it, and which repository it is, which your server looks for. Refuses a folder that wasn't picked, dropped or worked in. |
| `folders:files` | ask | `filesAt(cwd)` | The same for home, of a folder before a session runs there. Main refuses one that wasn't picked, dropped or worked in. |
| `cloud:open` | ask | `cloud.start(cwd, task)` | Run in cloud: saves a row for the task, then opens claude.ai in the browser with the task, its brief and the folder's repository filled in, or for one on Azure DevOps how to clone it. Answers with the row's id. Main reads the repository itself, and refuses a folder that wasn't picked, dropped or worked in, or whose origin is neither on GitHub nor on Azure DevOps; where the browser doesn't open, no row is left. |
| `tour:marks` | ask | `tour.marks(fn, onError)` | What the Tour marks features by, once, as `fn` subscribes: the day you first used each, by the feature's id, and the ids its list held when you last closed it. Null while Settings has the marks off. |
| `tour:marks-changed` | push | `tour.marks(fn, onError)` | The same again after each change. |
| `tour:tried` | ask | `tour.tried(id)` | You used the feature with this id; main adds the day, the first time only. Rejects anything that isn't an id: letters a to z, digits and hyphens, at most 60. |
| `tour:closed` | ask | `tour.closed(ids)` | You closed the Tour, whose list held these ids, so none of them is new any more. Rejects as `tour:tried` does. |
| `tour:forget` | ask | `tour.forget()` | Settings › General's Forget: removes the file. |
| `newer-build:get` | ask | `newerBuild.on(fn, onError)` | The newer build of MoonVane to tell of, once, as `fn` subscribes: its release's tag, when that was published, when the running one is from, how many changes it has, the newest three titles and its page on GitHub. Null when there is none, when you turned it down, and always in a checkout. |
| `newer-build:changed` | push | `newerBuild.on(fn, onError)` | The same again after each look at GitHub, and once you turned one down. |
| `newer-build:not-this` | ask | `newerBuild.notThis(tag)` | Not this one: nothing is said until there is a release after it. Rejects a tag that isn't the one it told of. |
| `schedules:list` | ask | `schedules.on(fn, onError)` | The sessions on a schedule, once, as `fn` subscribes: for each what it starts with, when it runs next, why its last run couldn't start, which time was skipped and how many earlier runs went to History. `goes` says which have a last run that isn't over, and whether it works or waits for you. `limitOpens` while the plan's limit is full and they wait for it. `untilQuit` when this computer can't keep them safely. |
| `schedules:changed` | push | `schedules.on(fn, onError)` | The same again after each change and each run, and when a run comes to work, wait for you or end. |
| `schedules:add` | ask | `schedules.add(ask)` | Schedules a session. Main checks each folder as `session:start` does, and keeps the mode that counts now ([decision 2434](../decisions/2434-a-scheduled-run-asks-before-it-sends.md)). Where the folder has settings that nobody answered for, it schedules nothing and says what they would load; the page asks and sends it again with the answer as `trusted` ([decision 2808](../decisions/2808-schedule-asks-for-trust-first.md)). Rejects a time that has passed. |
| `schedules:remove` | ask | `schedules.remove(id)` | Takes one off the schedule. A session it started stays. |
| `schedules:run` | ask | `schedules.run(id)` | Starts it now, which is the one run of a schedule for a single time. Rejects while its last run is at work or waits for you. |
| `cloud:list` | ask | `cloud.on(fn)` | The saved cloud sessions, newest first, once, as `fn` subscribes ([decision 1546](../decisions/1546-cloud-sessions-show-their-state-from-github.md)). |
| `cloud:changed` | push | `cloud.on(fn)` | The cloud sessions again after each change and each read of GitHub or Azure DevOps. |
| `cloud:show` | ask | `cloud.show(id)` | Opens claude.ai: with the session's task filled in again while nothing is pushed, for a task that was never sent, and after that on the session, or on the list of sessions when its commits don't name its page. |
| `cloud:remove` | ask | `cloud.remove(id)` | Takes a cloud session's row away. The session on claude.ai and its branch stay. |
| `cloud:check` | ask | `cloud.check()` | Reads GitHub or Azure DevOps for every cloud session now: what its branch has, with git in the folder it was opened from. Answers when all are read; a read that fails is on its row. |
| `cloud:work` | ask | `cloud.work(id)` | The files, with their lines, and the commits a cloud session's branch has over the branch it started from, read from the folder's clone as the last read of GitHub left it. Null before the first push and where the start branch isn't known. |
| `cloud:pull` | ask | `cloud.pull(id)` | Opens the cloud session's pull request in the browser. Refuses before it has one, and an address that isn't on the repository's own host, `github.com` or `dev.azure.com`. |
| `cloud:pull-draft` | ask | `cloud.draftPull(id, change)` | Has Claude write the title and description of a pull request from the cloud session's branch, read from the folder's clone. With `change`, it changes the title and description in it as its `asked` says. Sends nothing to the repository. |
| `cloud:pull-open` | ask | `cloud.openPull(id, text)` | Opens a draft pull request on Azure DevOps from the cloud session's branch into the one it started from, as you, with this title and description, and saves it on the row. Refuses, with nothing sent, when the branch has one already; says so when it is open but could not be saved. |
| `cloud:diff` | ask | `cloud.diff(id)` | What Review shows of a cloud session: its branch against where it left the branch it started from, read from the folder's clone. Refuses before the first push and where the start branch isn't known. |
| `cloud:lines` | ask | `cloud.lines(id, blob)` | A file's lines in the cloud session's repository by blob id, for the unchanged lines between hunks. |
| `cloud:folder` | ask | `cloud.findFolder(id)` | Find the folder…: asks in the system's folder picker where the session's folder is now, saves it on every row of that repository opened from the same folder, and reads them. Cancel does nothing. Refuses a folder that doesn't hold the session's repository. |
| `cloud:home` | ask | `cloud.home(id, answer)` | Bring home: makes a worktree in the profile on the cloud session's branch, starts a session in it and saves on the row where and when. Main tells that session what the cloud session did. Answers with its id as `session`; with the session that is open there already, or on its way, when asked again. Where the cloud session isn't done or closed, or your side and origin's both moved on, it does nothing and answers with what to ask as `asks`, until `answer` is `go`, `merge` or `as-is`. Refuses while the folder doesn't have origin's branch, and when the branch is checked out elsewhere. |
| `cloud:get` | ask | `cloud.get(id, merge, into)` | Get them: moves the worktree a cloud session was brought home to forward to what its branch has now. Where both sides moved on it does nothing and answers with how many commits each has that the other lacks; with `merge`, main has the session there merge them, the one named by `into` when its band asked. Answers null once done. Refuses while Claude works in the worktree and when no session is open there. |
| `cloud:leave` | ask | `cloud.leave(id)` | Not now: saves the branch's newest commit on the row as one you know of, so the session here says no more of it until there is another. |
| `cloud:image` | ask | `cloud.image(id, blob)` | A changed picture's bytes in base64, by its blob id now or before. |
| `folders:recent` | ask | `recentFolders()` | Folders Claude Code worked in, newest first. |
| `folders:dropped` | tell | `pathOf(file)` | The folder the user dropped, as the preload hands the page its path, so main knows it. |
| `setup:checks` | ask | `onSetupChecks(fn, onError)` | Home's setup checks, once. |
| `setup:checks-changed` | push | `onSetupChecks(fn, onError)` | Home's setup checks again after sign-in or alert settings change. |
| `setup:welcome` | ask | `setup.welcome()` | Whether the window opens on the guided start: a new user who hasn't finished or skipped it. |
| `setup:done` | ask | `setup.done()` | The user finished or skipped the guided start, so it doesn't open by itself again. |
| `setup:tools` | ask | `setup.tools()` | Where Claude Code, the GitHub CLI and the Azure CLI are on this computer, each null when it isn't there. Looked for again each time. |
| `setup:sign-in` | ask | `setup.signIn(tool)` | Opens a terminal that signs in with `claude`, `gh` or `az`: `claude setup-token`, `gh auth login` or `az login`. The page names the tool and main has the command. Rejects any other name, a tool that isn't there, and a computer without a terminal it knows. |
| `app:servers` | ask | `app.servers(session)` | The servers that `.claude/launch.json` in the session's folder names, each with its command, its address and how it stands ([decision 2384](../decisions/2384-the-running-app-shows-in-a-sealed-view.md)). Then those that still run though the file no longer names them, and what is wrong in the file. Reading it starts nothing. Rejects for a session without a folder here. |
| `app:changed` | push | `app.onServers(fn)` | A session's servers changed; the page asks `app:servers` again. |
| `app:start` | ask | `app.start(session, name)` | You pressed Start: runs the server of that name. The page names it, and main reads the command from the file. Once the first of those you started answers, its page opens, when the session has none. Rejects with why it can't, such as a port that is in use. |
| `app:stop` | ask | `app.stop(session, name)` | Stops a server and everything it started. |
| `app:output` | ask | `app.output(session, name)` | The last 100,000 characters a server wrote, without colours. |
| `app:page` | ask | `app.page(session, fn)` | Where the session's page is, whether it loads and why it didn't, its screen size, what Claude does on it and how many errors its console has, once, as `fn` subscribes; null while it has none. |
| `app:page-changed` | push | `app.page(session, fn)` | The same again after each change. |
| `app:go` | ask | `app.go(session, address)` | Goes to an address in the session's page, which opens if it hasn't. Rejects one that isn't on this computer. |
| `app:step` | ask | `app.step(session, how)` | Back, or reload past the cache. |
| `app:place` | ask | `app.place(session, place)` | Where in the window the page shows; null takes it out of sight, and it goes on. |
| `app:screen` | ask | `app.screen(session, size)` | The size the page is laid out in: `fit`, `phone`, `tablet` or `desktop`. Claude can set it too. |
| `app:focus` | ask | `app.focus(session)` | Gives the page the keyboard. |
| `app:picture` | ask | `app.picture(session)` | The page as a PNG in a `data:` address, to stand in for it while a menu or a dialog lies there. |
| `app:close` | ask | `app.close(session)` | Closes the session's page. Its servers go on. |
| `other-app:shown` | ask | `otherApp.shown(session, fn)` | The app of the computer's that Claude used last in the session: its window as a picture or in words, what Claude does there right now and where, and whether the turn still uses it ([decision 2405](../decisions/2405-you-allow-each-app-claude-uses.md)). Null while there is none. |
| `other-app:changed` | push | `otherApp.shown(session, fn)` | The same again after each change. |
| `other-app:stop` | ask | `otherApp.stop(session)` | You pressed Stop beside it: nothing more is done in the app, and Claude's turn ends, as by the stop key. |
| `other-app:close` | ask | `otherApp.close(session)` | Closes what shows of it. The app itself stays open. Rejects while Claude uses it. |
| `other-app:share` | ask | `otherApp.share(session)` | On Linux: the desktop asks which window you share, and its live picture shows when that is surely the one Claude uses ([decision 2620](../decisions/2620-a-shared-window-shows-when-it-is-surely-the-apps.md)). Rejects with why when it isn't, and changes nothing when you pick none. |
| `terminal:list` | ask | `terminal.list(session, fn)` | The session's terminals, each with the command that runs in it and why it is over, once, as `fn` subscribes. |
| `terminal:changed` | push | `terminal.list(session, fn)` | The same again after each change. |
| `terminal:start` | ask | `terminal.start(session, size)` | Opens a terminal with your shell in the session's folder, and answers with its id. Main has the folder and the shell. |
| `terminal:show` | ask | `terminal.show(id, fn)` | The last 200,000 characters a terminal wrote, for a page that shows it from now on. |
| `terminal:wrote` | push | `terminal.show(id, fn)` | Each piece a terminal writes after that. |
| `terminal:leave` | ask | `terminal.show(id, fn)` | The page shows it no more, once `fn` is unsubscribed. |
| `terminal:read` | ask | `terminal.read(id, chars)` | The page has drawn this much. A terminal waits once 200,000 characters aren't drawn yet. |
| `terminal:write` | ask | `terminal.write(id, text)` | You typed or pasted this. |
| `terminal:resize` | ask | `terminal.resize(id, size)` | How many characters fit in it now. |
| `terminal:end` | ask | `terminal.end(id)` | Ends a terminal with what runs in it. |
| `launch:open-at` | ask | `openAt()` | Settings › General's Open at launch. |
| `look:spinner` | ask | `onWorkingSpinner(fn, onError)` | Settings › Appearance's Working spinner, once. |
| `look:spinner-changed` | push | `onWorkingSpinner(fn, onError)` | The spinner again after each change. |
| `look:code` | ask | `onCodeLook(fn, onError)` | Settings › Code and diffs, once. |
| `look:code-changed` | push | `onCodeLook(fn, onError)` | Those again after each change. |
| `keys:vim` | ask | `onVimKeys(fn, onError)` | Settings › Vim's settings and the key of every shortcut (`keys.json`), once. A new window's first keys come with it, as `window.moonvaneKeys`. |
| `keys:vim-changed` | push | `onVimKeys(fn, onError)` | Those again after a Vim setting changes or `keys.json` is saved. |
| `claude:default-mode` | ask | `claudeDefaultMode(cwd?)` | The mode a folder's Claude Code settings start in, or only the user's own without `cwd`; only a folder main handed out. |
| `claude:default-model` | ask | `claudeDefaultModel(cwd?)` | The model Claude Code's settings pick (respecting `cwd`'s project settings when given). |

## Needs you

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `needs-you:get` | ask | `needsYou.onQueue(fn)` | All that Needs you lists, in its order (the sessions' cards, then mentions, failed builds, questions from the chats, pushes, your pull requests with new comments and what coordinators decided), the answers in the outbox (what each says and when it leaves) and Settings' order, once. The answer panel asks this and nothing else about what waits. |
| `needs-you:queue` | push | `needsYou.onQueue(fn)` | The same again after each change. |
| `needs-you:answer` | ask | `needsYou.answer(sessionId, msg)` | Answers a card now; false when it is gone. |
| `needs-you:hold` | ask | `needsYou.hold(sessionId, msg)` | Puts an answer in the outbox, until your next press or the end of the Undo window. |
| `needs-you:undo` | ask | `needsYou.undo(cardId)` | Takes an answer back out of the outbox. |
| `needs-you:send` | ask | `needsYou.send(sessionId, cardId)` | Sends a held answer now, at your next press; nothing when it has left or was taken back. |
| `needs-you:open` | ask | `needsYou.open(id)` | From the menu-bar panel: the window forward on Needs you, or on the entry `id` in it. |
| `needs-you:jump` | push | `needsYou.onJump(fn)` | Main brought the window forward (⌥⌘J, the menu bar, a notification), for an entry of Needs you, or a session that finished, when it names one. |
| `needs-you:chime` | push | `needsYou.onChime(fn)` | A card started waiting and Settings' Sound asks for a chime. |
| `needs-you:earlier-get` | ask | `needsYou.onEarlier(fn)` | The asks that left the queue, newest first, once (the Earlier list). |
| `needs-you:earlier` | push | `needsYou.onEarlier(fn)` | Them again after one leaves, or learns its session. |

## Pipelines

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `pipelines:runs` | ask | `pipelines.runs()` | The last runs on GitHub and in Azure DevOps, each as its own list, or what was read last and why it couldn't be read since. |
| `pipelines:jobs` | ask | `pipelines.jobs(run)` | A run's jobs with their steps, as they stand now, and whether Claude may read its log. |
| `pipelines:log` | ask | `pipelines.log(run, job, step)` | The log of a job, or of one step of it, cut around its errors. |
| `pipelines:explain` | ask | `pipelines.explain(run, job, step)` | Why Claude thinks that part failed, asked once for each try. Refused where Claude may not read the code. |
| `pipelines:rerun` | ask | `pipelines.rerun(run)` | Re-runs failed jobs or stages of a run on GitHub or in Azure DevOps, after the user confirms. |
| `pipelines:cancel` | ask | `pipelines.cancel(run)` | Cancels a queued or running run on GitHub or in Azure DevOps, after the user confirms. |
| `pipelines:definitions` | ask | `pipelines.definitions()` | Lists active GitHub Actions workflows and Azure DevOps pipeline definitions that can be started manually. |
| `pipelines:run` | ask | `pipelines.run(ask)` | Starts a manual run of a pipeline or workflow on the chosen branch with optional inputs, after the user confirms. |

## The sprint

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `sprint:team` | ask | `sprint.onTeam(fn, onError)` | The team you follow, once; none until you pick one. |
| `sprint:team-changed` | push | `sprint.onTeam(fn, onError)` | It again after you pick another, in Work or in Settings. |
| `sprint:read` | ask | `sprint.read(id)` | A sprint of the followed team, read from Azure DevOps now, and the names of all of them; the current one for `null`. |
| `sprint:sizes` | ask | `sprint.sizes(ids)` | How many items sprints of the followed team have, and how many are done, for the sprint menu. |
| `sprint:drop` | ask | `sprint.drop(item, drop)` | Moves a task to the column of the board it was dropped in, as you, and says whether it was taken or which fields it wants. A write to Azure DevOps: only your own drop of its card, or that drop's Undo. |
| `sprint:known` | ask | `sprint.known()` | The followed team's current sprint as last read, and when; maybe before this launch. |
| `sprint:teams` | ask | `sprint.teams()` | The teams whose sprint you can follow, yours first with their sprint and size. |
| `sprint:follow` | ask | `sprint.follow(team)` | Follows a team, as Settings › Accounts does. |
| `sprint:looks` | ask | `sprint.onLooks(fn, onError)` | How each team's sprints show, once. |
| `sprint:looks-changed` | push | `sprint.onLooks(fn, onError)` | It again after a change. |
| `sprint:look` | ask | `sprint.look(team, look)` | Remembers how a team's sprints show, from the View menu. |

## Work items

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `work:get` | ask | `work.onChange(fn, onError)` | Your open work items in Azure DevOps, once. |
| `work:changed` | push | `work.onChange(fn, onError)` | Them again after each read, or why it failed. |
| `work:read` | ask | `work.readNow()` | Reads your work items, discussions and failed builds now, unless a read is on its way. |
| `work:stand-up` | ask | `work.standUp()` | Your stand-up since the last workday, in Azure DevOps and on GitHub, written by Claude; its text is null when nothing is there. |
| `work:kept` | ask | `work.onKept(fn, onError)` | The old items you said are still yours, with when each had last changed, once. |
| `work:kept-changed` | push | `work.onKept(fn, onError)` | Them again after a change. |
| `work:keep` | ask | `work.keep(item)` | Keeps an old item until it changes. Kept in the settings; nothing goes to Azure DevOps. |
| `discussions:get` | ask | `discussions.onChange(fn, onError)` | The discussions on work items in Azure DevOps that concern you, once. Those on GitHub come with `github:get`. |
| `discussions:changed` | push | `discussions.onChange(fn, onError)` | Them again after each read, or why it failed. |
| `discussions:read` | ask | `discussions.readNow()` | Reads them now, GitHub's too, unless a read is on its way. |
| `discussions:set-aside` | ask | `discussions.setAside(what)` | Not now to the mention that waits in a discussion, or that taken back. Kept in the profile; nothing goes to Azure DevOps or GitHub. |
| `outbox:get` | ask | `outbox.onChange(fn, onError)` | The changes to work items and issues you approved while offline, once, in the order they go out. |
| `outbox:changed` | push | `outbox.onChange(fn, onError)` | Them again each time one waits, goes out, is held or is dropped. |
| `outbox:drop` | ask | `outbox.drop(key)` | Drops one that waits, by its key. |
| `outbox:send` | ask | `outbox.send(key)` | Sends one that was held since someone changed its item, if nobody has again. A write to Azure DevOps or GitHub: only after you were told what changed. |
| `builds:get` | ask | `builds.onChange(fn, onError)` | The failed builds on your branches in Azure DevOps, with why each failed, once. Those on GitHub come with `github:get`. |
| `builds:changed` | push | `builds.onChange(fn, onError)` | Them again after each read and each cause Claude finds, or why the read failed. |
| `item:known` | ask | `items.known(item)` | One work item as last read, maybe before this launch, and when; or null. |
| `item:read` | ask | `items.read(item)` | One work item with its discussion, tasks, code and attachments, read now. |
| `item:check` | ask | `items.check(item, ask)` | Has Claude hold an opened item's criteria against an open pull request it links, and gives what it found of each. The same asked again joins the one that runs. |
| `item:split` | ask | `items.split(item)` | Has Claude suggest the tasks an item breaks into, from its text and how others in the sprint were split. For an issue on GitHub, its sub-issues with their texts, from what it says and what was said on it. Creates nothing. |
| `item:history` | ask | `items.history(item, before)` | The last 200 or so saves of an item, newest first, each with who changed what; with `before`, the 200 before that one. |
| `item:draft` | ask | `items.draft(item)` | Has Claude draft your reply to the discussion of an opened item or issue, and gives it with the code it goes by. Nothing is sent. |
| `item:sum-up` | ask | `items.sumUp(item, upTo)` | Has Claude sum up the discussion of an opened item or issue, up to and with the comment `upTo`; null when Settings has it read none. |
| `item:organizations` | ask | `items.organizations()` | The organizations the sign-in reaches, where the palette looks for an item by its number. |
| `search:find` | ask | `search.find(search)` | The items of the project of the team you follow, newest or last moved first: the open ones, or done ones too, or every item with the words in its title or number. The first 200, and the numbers of the rest. Null until you follow a team; when the sign-in is refused, why. The next one ends the one before. |
| `search:issues` | ask | `search.issues(search, after, within)` | The issues of the GitHub repositories you track, or `within` one of them, in the same order and with the same words or number, 50 at a time from `after`; null while GitHub isn't used, or for one you don't track. |
| `search:more` | ask | `search.more(project, ids)` | The items with these numbers, at most 200. |
| `item:start` | ask | `items.start(project)` | What a session from a work item of the project, or a build of one of its repositories, starts with: the repository's local checkout in Settings for a build, the folder the last one started in for an item, or null, and whether Claude may read discussions. |
| `item:picture` | ask | `items.picture(organization, src)` | A picture in an item's text, or in a comment on a pull request, as a data URL. Refused for anything but an attachment in that organization, so the sign-in goes nowhere else. |
| `item:comment` | ask | `items.comment(item, reply)` | Adds a comment to the discussion of an item read before, as you, and says whether it arrived, or that it waits for a connection. A write to Azure DevOps or GitHub: only Send on the sheet that shows it. |
| `item:states` | ask | `items.states(item)` | The states an item read before can go to, and the one it is in, in the order the team's process or GitHub has them. |
| `item:sprints` | ask | `items.sprints(item)` | Where an item read before can go among the sprints of the team you follow: the one after the current sprint, or the current one when it isn't in that, and the backlog. Empty for an item of another project. For an issue, the open milestones of its repository. |
| `item:move` | ask | `items.move(item, move)` | Moves an item read before to another state or sprint, or gives an issue to other people, as you, and says whether it was taken or which fields it wants. A write to Azure DevOps or GitHub: only Send on the sheet that shows it. |
| `item:teammates` | ask | `items.teammates(item)` | The people in the team you follow, who can get the tasks of an item read before. Empty for an item of another project. For an issue, those GitHub lets its repository's issues be given to. |
| `item:people` | ask | `items.people(item)` | The people a comment on an item can name, beside those on it: the team you follow, or the project's default team for an item of another project. For an issue, those GitHub lets you name in its repository. |
| `item:linkables` | ask | `items.linkables(item, ask)` | What a comment on an item can link: the item (`#`) or pull request (`!`) with a number, in the whole organization. For words, up to 20 items of the item's project that have them, or its 100 newest pull requests. For an issue, the issues and pull requests of its repository. |
| `item:create-tasks` | ask | `items.createTasks(item, tasks)` | Makes tasks, or sub-issues on GitHub, under an item read before, as you, one after the other, and says which were made and why the next wasn't. A write to Azure DevOps or GitHub: only Create on the sheet that shows them. |
| `item:edit` | ask | `items.edit(item, edit)` | Changes the title, description or acceptance criteria of an item read before, as you, and says whether it was taken or someone changed the same text. A write to Azure DevOps or GitHub: only Send on the sheet that shows it. |
| `item:link` | ask | `items.link(item, pull)` | Links a pull request to an item read before, as you, and says whether Azure DevOps took it. A write to Azure DevOps: only Send on the card that shows it. |
| `follows:get` | ask | `follows.onChange(fn)` | What the sessions started from work items offer to do to them, now that their pull requests opened or were merged, once. |
| `follows:changed` | push | `follows.onChange(fn)` | The same, after each change. |
| `follows:answer` | ask | `follows.answer(answer)` | An offer you sent or said Not now to, so it isn't made again. Kept in the profile; nothing goes to Azure DevOps. |

## Review and pull requests

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `review:diff` | ask | `review.diff(sessionId, scope)` | A session's changes in one scope. Since they parted is `{ parted }`, the commit from the row's Would conflict line. |
| `review:changed` | ask | `review.changed(sessionId)` | The files a session has changed since it started, without their diffs, for a mockup's Review changes. |
| `review:done` | ask | `review.reviewed(sessionId, sent)` | Moves Since my review to now, and has the session keep the comments you asked for changes with (`sent`, none once you approve) for Claude's answers. |
| `review:skills` | ask | `review.skills(sessionId)` | The review skills in the session's folder and in `~/.claude`, the one you started last in its repository first; none for a session that changes no file. |
| `review:start-skill` | ask | `review.startSkill(sessionId, name)` | Starts a review skill on what the session changed, as another session in its folder, and answers with that one's id. Rejects when the skill or the session is gone, or when the folder's start wasn't kept. |
| `review:tick` | ask | `review.tick(sessionId, by, n, ticked, text)` | Ticks or unticks the `n`th finding, from 0, of what the skill `by` found in the session's changes. `text` is what Claude is told of it, when you changed that. |
| `review:over` | ask | `review.over(sessionId, by)` | You sent or discarded what the skill `by` found in the session's changes. |
| `review:settle` | ask | `review.settle(sessionId, n)` | You are done with the comment that has number `n`. |
| `review:newer` | ask | `review.newer(sessionId)` | How many files have changed since Review last read the session's folder. |
| `review:blobs` | ask | `review.blobs(sessionId, paths)` | The git blob id of each file as Review last read the folder, null for one that isn't there, for the files Claude left as they were. |
| `review:lines` | ask | `review.lines(sessionId, blob)` | A file's lines, for the unchanged lines between hunks. |
| `review:image` | ask | `review.image(sessionId, blob)` | A changed picture's bytes in base64, as it is now or was before. |
| `review:revert` | ask | `review.revert(sessionId, path, hunk)` | Takes one hunk back out of a file. |
| `review:edit` | ask | `review.edit(sessionId, path, hunk)` | Writes the lines you changed yourself into a file; rejects when the file is not what you read any more. |
| `review:since-message` | ask | `review.sinceMessage(sessionId, messageId)` | The files that changed since one of your messages, for Rewind to here, and which of them not only Claude changed; null when MoonVane doesn't have the folder from then. |
| `review:put-back` | ask | `review.putBack(sessionId, messageId, paths, seen)` | Puts files back as they were at that message; rejects, and changes nothing, when one isn't as the window read it. |
| `review:open` | ask | `review.open(sessionId, path, line)` | Opens a file in Antigravity, at a line: a relative path in the session's folder, refused when it leads outside it; an absolute path wherever it is, if it names a file ([decision 0034](../decisions/0034-claude-opens-absolute-paths.md)). |
| `review:open-change` | ask | `review.openChange(sessionId, path, line)` | The same for a file of the changes, or one that Claude's answer names: a relative path is from the repository's root. |
| `review:drafts-kept` | ask | `review.draftsKept()` | You added or changed a draft in a session's review: writes the page's storage to disk, so a crash doesn't lose it. |
| `pulls:get` | ask | `pulls.onChange(fn, onError)` | The pull request inbox, once. |
| `pulls:changed` | push | `pulls.onChange(fn, onError)` | The inbox again after each sync. |
| `pulls:sync` | ask | `pulls.syncNow()` | Syncs now, or once more after the sync on its way, and reads GitHub again (Try again, R). |
| `pulls:diff` | ask | `pulls.diff(pull, range?)` | A pull request's files, from Azure DevOps: every change, or from one push to another. |
| `pulls:lines` | ask | `pulls.lines(blob)` | A file's lines in a pull request. |
| `pulls:image` | ask | `pulls.image(blob)` | A changed picture's bytes in base64, from the blobs a pull request's diff kept. |
| `pulls:definitions` | ask | `pulls.definitions(pull, name, path)` | The files of a pull request's commit where a name may be declared, with their text and the lines, searched in MoonVane's clone; or that the clone doesn't have the commit yet. Runs and fetches nothing, takes only an identifier, and a new search rejects the one before. |
| `pulls:threads` | ask | `pulls.threads(pull)` | The comment threads people wrote on it. |
| `pulls:avatar` | ask | `pulls.avatar(avatar)` | A person's picture from Azure DevOps as a data URL, by the name the inbox or a thread gives it. Refused for an organization no pull request in the inbox and no opened work item is from; rejects when Azure DevOps sends no picture. |
| `pulls:reply` | ask | `pulls.reply(pull, reply)` | Your reply in a reviewer's thread on your own pull request, resolving it if asked; posted only on Reply. Rejects with what went out. Refused for a pull request that isn't yours. |
| `pulls:own` | ask | `pulls.own(pull)` | Your own pull request's session, which can edit, in a worktree of MoonVane's clone on a local branch with no remote: a new one or the one it has; its id. Null when Settings has Claude read no code there. Refused for a pull request that isn't yours. |
| `pulls:review` | ask | `pulls.review(pull)` | Start review of a teammate's pull request: the id of its read-only session ([decision 0050](../decisions/0050-review-is-a-read-only-session.md)), the one it has or a new one in its worktree, which may still be starting; null when Settings has Claude read no code in the repository. Claude's first read of it comes next when it is in line. Refused for your own. |
| `pulls:fix-state` | ask | `pulls.fixState(pull)` | Your own pull request's fix branch against its branch on Azure DevOps or GitHub, fetched afresh: the commit it is at, the commits to push and how many it lacks; null before a fix starts. |
| `pulls:push` | ask | `pulls.push(pull, head)` | Pushes the fix branch up to `head`, the commit `pulls:fix-state` told of, to the pull request's branch, never forced; rejects when that branch moved since, or when the fix branch no longer has `head`. |
| `pulls:target` | ask | `pulls.target(pull)` | Readies your own pull request's branch for its session to merge the target into: fetches the target, and brings in commits pushed from elsewhere. Answers the ref that has the target; rejects when it is merged there already. Sends nothing. |
| `pulls:bring-in` | ask | `pulls.bringIn(pull)` | Merges commits pushed to the pull request's branch from elsewhere into the fix branch; a conflict is undone and rejects. |
| `pulls:waiting` | ask | `pulls.setWaiting(pull, on)` | Sets the tag *Waiting for Reviewer* on your own pull request, a label on GitHub, or takes it off. Sent only on your press. Rejects with whether it went out. Refused for a pull request that isn't yours. |
| `pulls:ready` | ask | `pulls.markReady(pull)` | Marks your own draft ready for review, which asks its reviewers. Sent only on your press. Rejects with whether it went out. Refused for a pull request that isn't yours. |
| `pulls:merge` | ask | `pulls.merge(pull, ask)` | Merges your own pull request at the commit you saw, with your choices: in Azure DevOps squash, delete the branch and close its tasks; on GitHub the way to merge and delete the branch, or no way to put it in the merge queue. Sent only on the button of the dialog. Answers `merged`, `merging` when the host is still at it, or `queued`; rejects with why it wasn't merged, or that it may have been. Refused for a pull request that isn't yours ([decision 0061](../decisions/0061-merge-from-the-list.md)). |
| `pulls:suggest` | ask | `pulls.suggest(pull)` | Claude's next step for each reviewer's open thread on your own pull request (fix, one-line, answer or push back), why, and a draft reply; read-only, refused when Settings has Claude read no code there. |
| `pulls:comments` | ask | `pulls.onComments(fn, onError)` | The new reviewer comments on your own pull requests, on Azure DevOps and GitHub, as of the last sync. |
| `pulls:comments-changed` | push | `pulls.onComments(fn, onError)` | The new comments again, after a sync or after you open one of your pull requests. |
| `pulls:findings` | ask | `pulls.onFindings(fn, onError)` | What review skills found in the pull requests in your list, by pull request, the newest report first. Rejects when the file that keeps them can't be read. |
| `pulls:findings-changed` | push | `pulls.onFindings(fn, onError)` | The same again, after a session hands findings in. |
| `pulls:skills` | ask | `pulls.skills(pull)` | The review skills in your folder of the pull request's repository and in `~/.claude`, the one you started last in it first with when, and that folder; none when MoonVane knows no folder, or has Claude read no code there. |
| `pulls:start-skill` | ask | `pulls.startSkill(pull, name, more)` | Starts a review skill on the pull request as a session in that folder, with what you wrote after its number, keeps it as the one you used last in the repository, and answers with the session's id. Rejects once the folder has no such skill, or the pull request left the list. |
| `pulls:seen` | ask | `pulls.seen(pull)` | You opened your own pull request: its comments so far are seen, and Needs you stops listing them. |
| `pulls:read` | ask | `pulls.read(pull)` | You opened the review of your own pull request: Claude's first read of it, with its chapters, comes next and again at each push; nothing is read when Settings has Claude read no code there. Refused for a pull request that isn't yours. |
| `pulls:read-again` | ask | `pulls.readAgain(pull)` | Claude's first read of it again, next in line, after one that failed. Refused when Settings has Claude read no code there. |
| `pulls:read-next` | ask | `pulls.readNext(pull)` | You show the review of a teammate's pull request again: Claude's first read of it comes next when it is in line, and else nothing changes. |
| `pulls:push-read` | ask | `pulls.pushRead(pull, range)` | Claude's read-only read of one push against an earlier one: what it changed, and whether it answers each open thread. |
| `pulls:iterations` | ask | `pulls.iterations(pull)` | Its pushes, oldest first: who and when, the commits, how many files each changed, and the one your vote was on. |
| `pulls:post` | ask | `pulls.post(pull, comments, settles, vote, at)` | Posts your comments, the threads you resolved or marked won't fix, and your vote; once all of it is out, the review's session is marked done. `at` names the push the window shows. When there is a newer one the window hasn't told you of, nothing is posted, and the answer says what was pushed and where each comment goes. On GitHub the comments on lines and the verdict go as one review, then the rest. |
| `pulls:post-left` | ask | `pulls.postLeft(pull, comments, settles, seen)` | Posts your drafts on a review whose pull request is open and no longer asks you, as comments and never with a vote or a verdict. A write to Azure DevOps or GitHub: only Post on that review sends it. Refused unless the last sync said so of a review of yours, the place it is in says now that it is open, and you are signed in as who began the review. A newer push than `seen` stops it, as in `pulls:post`, and on GitHub also a comment that it takes on no line (`aside`), until `seen` is the push it named. |
| `pulls:left-threads` | ask | `pulls.leftThreads(pull)` | The threads on such a pull request, so that only replies and thread states that can go are counted. |
| `pulls:posted` | ask | `pulls.posted()` | What of the reviews you posted is sent while the window may still have it as drafts, and what is unsure, after a quit or a crash; the window drops those drafts before it first shows. |
| `pulls:posted-put-away` | ask | `pulls.postedPutAway()` | Your drafts are kept without what went out: writes the page's storage to disk and forgets the reviews that `pulls:posted` tells of. |
| `pulls:viewed` | ask | `pulls.viewed(pull)` | The files you marked viewed in a pull request, each with the version you saw. |
| `pulls:mark-viewed` | ask | `pulls.markViewed(pull, files, on)` | Marks files of it viewed, or not any more; the inbox's count follows. Rejects when it couldn't be kept for the next launch. |
| `pulls:open-file` | ask | `pulls.openFile(repoKey, path, line)` | Opens a file in a repository's local checkout in Antigravity, at a line; refused when no checkout is set or the path leads outside it. |
| `pulls:repo-checkouts` | ask | `pulls.onRepoCheckouts(fn, onError)` | Configured local checkout folders for Azure DevOps repositories, once. |
| `pulls:repo-checkouts-changed` | push | `pulls.onRepoCheckouts(fn, onError)` | Those checkouts again after Settings › Accounts changes one. |
| `pulls:session-pull` | ask | `pulls.sessionPull(sessionId)` | Your open pull request from a local session's branch, by its key and whether it is a draft, with the repository's name while that is on GitHub and you don't track it; or the pushed branch, on GitHub or in Azure DevOps and not the default one, that it can open a draft pull request from, with how many commits it has over its target. Null for neither: not eligible, no commits of its own, a teammate's is open, or its last one was merged or closed at the same commit. |
| `pulls:session-open` | ask | `pulls.openSessionPull(sessionId, text)` | Opens a draft pull request on GitHub or in Azure DevOps from a local session's pushed branch, as you; sent only on Open pull request in the sheet. Gives the pull request, or why its repository allows no drafts, with nothing opened; `text.ready`, on a press of its own after that, opens it ready for review. |

## Handoffs

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `handoff:write` | ask | `handoff.write(sessionId)` | Writes a handoff from a session into its repository's `docs/handoffs/`; resolves with it as saved. |
| `handoff:save` | ask | `handoff.save(file, outline)` | Saves the handoff sheet's edits over the outline of a file `handoff:write` made since launch, keeping MoonVane's checks; resolves with it as saved. |
| `handoff:read` | ask | `handoff.read(file, live?)` | A handoff main wrote since launch or a session started from, read back for the banner's Open or Edit (`live` refreshes the uncommitted file count from disk). |
| `handoff:start` | ask | `handoff.start(file, mode, model)` | Starts a fresh session from a file `handoff:write` made since launch, or one a plan's phase wrote (History's Start again, outside the plan's run), linked to it; resolves with its id and the first message to send. |
| `handoff:ask` | ask | `handoff.ask(from, question)` | Asks a read-only fork of the Claude Code session `from` one question, in the folder its own transcript names; resolves with the answer, and the session stays as it was. |
| `plan:open` | ask | `plan.open(cwd)` | The folder's plans with a phase left to do (`docs/plan.md`, `plan.md` and `docs/plans/*.md`), each with its next phase. Only in a folder main handed out. |
| `plan:run` | ask | `plan.run(cwd, mode, model, item, file, commitEachPhase, folders, worktree?)`, `plan.runIn(session, file, commitEachPhase)` | Run as phases: starts a session, for the work item if there is one, on the plan's first phase not done: the `file` that `plan:open` lists, one the user picks when it is null, or without it `docs/plan.md`, else `plan.md`, else one the user picks; resolves with the session and its first message, or null when the user cancels. Optional `commitEachPhase` records whether Claude commits each phase's own changes locally or leaves them uncommitted (hiding the uncommitted-paths warning on Phase done). Optional `worktree` starts phase 1 in a new worktree of the folder (copying an untracked plan file into it so every phase stays in that worktree); refused together with `session`. Only in a folder main handed out, and the session works in `folders` too, as with `session:start`. With `session` it starts none: that open session, not read-only and not stopped, runs the phase in its own folder, and the window sends it the message; refused while another open session still works on that phase. |
| `plan:save` | ask | `plan.save(cwd, draft, file)` | Saves the New plan sheet's plan as a new file in the folder's `docs/plans/`, kept out of git, or over `file` if this saved it since launch; resolves with the file. Only in a folder main handed out. |
| `plan:ending` | ask | `plan.ending(cwd)` | What follows a phase of a plan in a folder: Settings › Sessions' At the end of a phase, and whether the folder is in a git repository, which a handoff needs. |
| `plan:draft` | ask | `plan.draft(cwd, goal)` | Has Claude read the folder, read-only, and split the goal into a plan: a name and phases with steps, not a file yet. Resolves with null when it was cancelled or a newer draft took its place. Only in a folder main handed out. |
| `plan:change` | ask | `plan.change(cwd, draft, asked)` | Has Claude change a plan that is no file yet as asked, read-only; resolves with the whole plan and a sentence on what it did, or null as `plan:draft` does. Only in a folder main handed out. |
| `plan:draft-cancel` | ask | `plan.cancelDraft()` | Stops the draft or change under way and its Claude Code process; does nothing without one. |
| `plan:get` | ask | `plan.watch(id, fn)` | A session's plan run as its plan strip shows it, once, as `fn` subscribes; null when it runs none. |
| `plan:changed` | push | `plan.watch(id, fn)` | A session's plan run again after each edit to its plan file. |
| `plan:stop` | ask | `plan.stop(id, action?)` | Stop on the banner of a phase started on its own: pauses and returns files changed since the phase started when `action` is omitted and files changed, or drops that session's phase from its plan run, putting back the record it took over, and archives the session (`"keep"` keeps files, `"revert"` reverts only that phase's edits). Refused when the phase was run in a session that was already open. |
| `plan:continue` | ask | `plan.continuePaused(id)` | Continues a plan paused on relaunch: writes the handoff from session `id`, unless it saved one, and starts the next undone phase in one press, returning its id and first message. |
| `plan:leave-paused` | ask | `plan.leavePaused(id)` | Dismisses the paused-on-relaunch prompt for session `id` for this launch. |
| `plan:unqueued` | ask | `plan.unqueued(id, text)` | The user deleted a message from a session's queue. When it was the message of the phase the session runs, `phase_done` counts once the next message goes to Claude. |
| `phase:get` | ask | `plan.onPhaseDone(id, fn)` | The last phase a session ended with MoonVane's checks, once, as `fn` subscribes; null before any. |
| `phase:done` | push | `plan.onPhaseDone(id, fn)` | A session's phase ended (its plan file ticks it), with MoonVane's checks; null once the session runs another phase. |
| `phase:next` | push | `plan.onPhaseNext(fn)` | What follows a phase's end, by Settings' At the end of a phase: open the handoff sheet, the next phase started on its own with its first message, the open session that already runs it, or why that failed. |

## History, usage and feedback

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `history:list` | ask | `history.list()` | Past Claude Code sessions, each with its screen and decision counts, its repository and its place; a review session is named after its pull request, with where that is while it is in the inbox. |
| `history:screens` | ask | `history.screens()` | Screens past sessions made. |
| `history:decisions` | ask | `history.decisions()` | The surfaces answered in past sessions, each with what was decided. |
| `history:search` | ask | `history.search(query, ids)` | Sessions whose transcript holds a query. |
| `history:preview` | ask | `history.preview(sessionId)` | One past session's preview. |
| `history:around` | ask | `history.around(sessionId, since, at)` | What was said in a past session before and after something it asked, for Needs you's Earlier. |
| `history:archived` | ask | `history.archived()` | The past sessions archived in History. |
| `history:archive` | ask | `history.archive(sessionId, archived)` | Archives or restores one. |
| `history:reopen` | ask | `history.reopen(sessionId)` | Reopens a past session in place; a review session's goes to its pull request's one session, and fails once the pull request has left the inbox. The talk of a [template draft](../glossary.md) reopens as that draft's session, as `template-drafts:talk` has it. |
| `history:bring-back` | ask | `history.bringBack(sessionId)` | Puts back the worktree that archiving a session removed, before Back to CLI copies a command that goes there; does nothing for any other folder. |
| `history:checkout-branch` | ask | `history.checkoutBranch(sessionId)` | Switches the repository's main checkout folder to the branch a past session worked on; refuses when the working tree has uncommitted changes, the branch is gone, another worktree holds it, or the session is a pull request review. |
| `history:kept` | ask | `history.kept()` | Why each worktree MoonVane made is still there with no session in it, by the last session that worked there. |
| `history:continue` | ask | `history.continueFrom(sessionId)` | Continues it in a new session; refuses a review session, since a pull request has one. |
| `history:plans` | ask | `history.plans()` | Plans run as phases, each phase's session, tokens and handoff. |
| `usage:days` | ask | `spendByDay()` | Spend per day, for the usage popover. |
| `usage:warning` | ask | `onUsageWarning(fn, onError)` | Settings' usage warning level, once. |
| `usage:warning-changed` | push | `onUsageWarning(fn, onError)` | The level again after each change. |
| `handoff:at` | ask | `onHandoffAt(fn, onError)` | Settings › Sessions' Suggest a handoff at, once. |
| `handoff:at-changed` | push | `onHandoffAt(fn, onError)` | It again after each change. |
| `drawing:ended` | push | `onDrawingEnded(fn)` | A [drawing with code](dsl-surfaces.md#drawings-with-code) ended: the host of its address, and why. Main ended it for its memory (`memory`) or for keeping a core busy (`busy`), for slowing the window (`slow`) or for a page it put inside itself (`frame`), or its process crashed (`crashed`). `{ left }` holds the address it tried to go to. |
| `drawing:ask-frames` | push | none | Main asks, once a second while drawings with code run, how fast the window's frames come. The preload answers by itself. |
| `drawing:frames` | tell | none | The answer: how many milliseconds a frame takes, or null when the window hasn't the focus or its page is busy itself. |
| `feedback:open` | push | `feedback.onOpen(fn)` | Send feedback was asked for: the frozen window's picture and where it saves. |
| `feedback:send` | ask | `feedback.send(report)` | Saves the feedback and files its issue. |
| `feedback:ask` | tell | `feedback.ask()` | Asks for Send feedback from the page (Space f), as the Help menu does. |
| `surface:save-template` | ask | `saveTemplate(cwd, dsl, as?)` | Saves a surface as a new `.kdl` file and resolves with its path. Without `as`: in `.moonvane/surfaces/` of a folder main handed out, named after the surface's title, with its path there. With `as` (`name`, `when` or null, `shelf`): named after that name, beginning with `# template:` and `# when:` lines, on the project's shelf or, for `own`, in the profile's `library`, with its whole path. Refuses source with an error, and never writes over a file: a taken name gets a number. Sends `templates:changed`. |
| `templates:list` | ask | `templates.list(cwd?)` | Your shelves of [templates](dsl-surfaces.md#slots-persistence-and-replies): your own, from the profile's `library`, and the kit of each project you worked in, newest first. Each template comes with its file, its name, what it is for, whether Claude is told of it, when the file changed, and what is wrong with it, with line and column, when it has an error. A project's shelf also has its macros and tokens, and the text of its `macros.kdl` (`macrosSource`) while that file has no error, with which the window draws a template that uses a macro, and a macro alone. Main hands the projects' folders out. With the folder of a session in a worktree MoonVane made, the answer also has the worktree's own shelf (`worktree`): its templates, its branch, the repository's folder, which templates that folder has the same, and which it changed or deleted while the branch left them alone. It is read by the worktree's own trust ([decision 2941](../decisions/2941-a-worktrees-templates-are-read-by-its-own-trust.md)). A kit is read only where you had MoonVane remember your trust in the folder's settings as they are now; another lists as `trusted: false`, with nothing of it ([decision 2795](../decisions/2795-the-window-lists-a-kit-only-where-trust-is-remembered.md)). `hasDrafts` says that you have a template draft, which the Library shows too. |
| `templates:read` | ask | `templates.read(at, alone?)` | One template's source, by its shelf and its file's name. With `alone`, a project's template comes with its kit's macros turned into primitives, for a session or a picture that hasn't the kit. In a worktree MoonVane made, only this, `delete`, `tell` and `used` work. This and each change below refuse a folder main didn't hand out, a project's shelf that isn't read, and a name that isn't a `.kdl` file itself in the shelf's folder, is a kit's `tokens.kdl` or `macros.kdl`, or is gone. |
| `templates:rename` | ask | `templates.rename(at, name)` | Gives a template another name: in the `# template:` line its file begins with, and as its file's name. Resolves with the file's name now. The new file is written first, under a free name, and then the old one goes; a name that gives the file it has changes only the line. |
| `templates:describe` | ask | `templates.describe(at, when)` | Writes what a template is for as its `# when:` line, or with null takes the line out. |
| `templates:duplicate` | ask | `templates.duplicate(at, name)` | Copies a template to a new file on the same shelf, called `name`, and resolves with that file's name. |
| `templates:move` | ask | `templates.move(at, to)` | Moves a template to another shelf: yours, or the kit of a folder main handed out. The new file is written first, under a free name, and then the old one goes. Resolves with the file's name there. |
| `templates:delete` | ask | `templates.remove(at)` | Moves a template's file to the system's trash (`shell.trashItem`). |
| `templates:tell` | ask | `templates.tell(at, told)` | Whether new sessions' prompts list a template: kept in [`untoldTemplates`](settings.md), which a rename, a move and a delete keep in step. A template in a worktree MoonVane made is kept there by its path in the repository's folder. |
| `templates:used` | ask | `templates.used(at)` | Records that a template was used now, to start a surface or a session: in the profile's [`template-uses.json`](profile.md), by the file's path, not in the template's file. A template in a worktree MoonVane made goes by its path in the repository's folder. A list then has it as the template's `used`, and a new session's prompt gives the templates used last the room when there are more than [`templatesToldMost`](settings.md). A rename and a move keep it, a delete drops it. |
| `templates:changed` | push | `templates.onChange(fn)` | The files of a shelf in the last list changed, or the branch of a worktree it was asked for, in MoonVane or outside it, so the window lists again. A shelf whose folder wasn't there at that list isn't followed until the next one. |
| `template-drafts:list` | ask | `templateDrafts.list()` | Your [template drafts](../glossary.md), from the profile's [`template-drafts`](profile.md), the one changed last first. Each comes with its id, what you first asked for, empty for a change to a template before you asked for anything, the template it changes (`of`) or null, the title of the surface drawn so far, or what the template it changes is called, or null, whether anything is drawn, whether it is a change in which nothing was changed or asked yet (`untouched`), when it changed, the folder its talk with Claude is in or null before it has one, and what is wrong with the drawing, with the line and column when the DSL says. A change to a project's template is checked with that kit's macros, and says so when the kit isn't read. `macros` is the text of that kit's `macros.kdl`, for the window to draw the change with; null for any other draft, and while the kit isn't read. `unkept` says why what Claude drew last couldn't be kept in the draft; null once a drawing is, and after a restart. A draft whose file can't be read lists with why, so it can be deleted. The source is read as text; nothing in it runs. |
| `template-drafts:start` | ask | `templateDrafts.start(asked)` | Starts a draft from what you want the template to show, at most 16,000 characters, and resolves with its id. With no words it is a blank draft: the first message you send in its session is kept as what you asked for, and it is removed when that session is archived before then, or none could begin ([decision 2948](../decisions/2948-a-draft-can-begin-blank-in-its-session.md)). |
| `template-drafts:edit` | ask | `templateDrafts.edit(at)` | The draft that changes a template, by its id: the one there is, else a new one that holds the template's source, its example data included. Refuses what `templates:read` refuses, and a template in a worktree MoonVane made, as the other changes do. The draft goes on with its template when `templates:rename`, `templates:describe` or `templates:move` changes that, and stays when it is deleted ([decision 2932](../decisions/2932-a-change-to-a-template-is-a-draft-that-knows-it.md)). |
| `template-drafts:read` | ask | `templateDrafts.read(id)` | What is drawn in a draft: the source of the surface so far (`dsl`, empty before the first one), and the data Claude named to try it with, three sets at most: `shown`, its name for the data the draft was drawn with, which the source holds, or null before it named any, and `others`, two at most, each a name and its `$data`. `mine` says that you wrote the source since Claude last drew. This and each call below refuse an id that names no draft, and read nothing through a link. |
| `template-drafts:write` | ask | `templateDrafts.write(id, dsl)` | Keeps `dsl`, at most 1,000,000 characters, as what is drawn in a draft, in one rename. It needn't be a surface that can be shown yet. An open session that makes the draft gets it too, and goes on from it. One in another folder than the project of the template it changes gets it with that project's macros turned into primitives, as its first message has it. |
| `template-drafts:delete` | ask | `templateDrafts.remove(id)` | Moves a draft's file to the system's trash (`shell.trashItem`). |
| `template-drafts:save` | ask | `templateDrafts.save(id, cwd, as)` | Names and saves a draft as a template, by the same path as `surface:save-template` with `as`: on your own shelf, or in the kit of `cwd`, a folder main handed out, where it may use that kit's macros while the kit is read. Resolves with the template's path. The draft's file is removed only once the template is written; a save that is refused, also for a draft with nothing drawn, leaves the draft. Main makes one change to the drafts at a time, so a write asked for while a draft is saved waits, and is then refused as the draft is gone. |
| `template-drafts:save-over` | ask | `templateDrafts.saveOver(id, over?)` | Saves a draft in place of the template it changes: main puts what the file held in the system's trash, as a file of its name, writes the draft's source with the line endings the file had, removes the draft, sends `templates:changed` and resolves with null. When the file no longer holds what the draft was made from (or `over`, when saving over a newer disk version you already compared against), nothing is saved and it resolves with what the file holds now. Refuses, and leaves both, for source with a mistake, with its line; for a template that is gone, or whose shelf isn't read; and for a draft that changes none. |
| `template-drafts:talk` | ask | `templateDrafts.talk(id, cwd, asks?)` | The session in which you and Claude make a draft, by its id: the open one, started again if it stopped; else one that goes on with the draft's talk, in the folder that had; else a new one in `cwd`, a folder main handed out, whose first message is `asks`, kept as what you asked for, or without it what you asked for before; for a blank draft it starts with no message. What the draft holds already goes along in that message, which says so when it is a template you have. Rejects, and starts nothing, for a change to a template without any words, for a message over 20,000 characters, for a talk whose folder is gone or that Claude Code no longer has, and for a draft saved or deleted meanwhile. Main keeps the draft Claude draws in that session, and the data it names to try it with, until the draft is saved or deleted ([decision 2890](../decisions/2890-a-session-that-makes-a-template-draws-its-draft.md)). |
| `template-drafts:changed` | push | `templateDrafts.onChange(fn)` | A draft was started, written, saved or deleted through MoonVane, or its session drew in it, or one of those was refused, or a file of a shelf changed, as the macros that a change to a template may use, so the window lists again. The drafts' own folder isn't watched. |

## Window and Settings

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `quit:get` | ask | `quit.onChange(fn)` | What ⌘Q asks while sessions are busy, once, as `fn` subscribes; null while it asks nothing. |
| `quit:changed` | push | `quit.onChange(fn)` | The same after each change: the busy sessions, what you allowed there that hasn't left yet, and whether MoonVane asks or waits for them. |
| `quit:answer` | ask | `quit.answer(to)` | Your answer: `stay`, `now`, `later`, once they are done, or `leave`, now with them going on for the next MoonVane. |
| `errors:get` | ask | `errors.onChange(fn)` | Active runtime errors buffered in main, once, as `fn` subscribes. |
| `errors:changed` | push | `errors.onChange(fn)` | The active runtime errors again after one arrives or is dismissed. |
| `errors:dismiss` | ask | `errors.dismiss(id)` | Dismisses one runtime error banner by id. |
| `view:failed` | ask | `viewFailed(view, text)` | Puts a view that couldn't be drawn in main's log, with its error, and resolves with the id it has there. The window and the answer panel may ask it. |
| `performance:timeline` | ask | `performance.timeline(span)` | What the [record](profile.md#performance) says of the last 10 minutes, today or 7 days, in at most 160 steps, each with the most that was used in it. |
| `performance:now` | ask | `performance.now()` | What each part, session and process uses, counted since it was asked last, or over a second when that was more than 10 seconds ago. |
| `performance:improve` | ask | `performance.improve(from, to)` | Writes the readings between two times to a file of their own, and names it with your checkout of MoonVane, for a session to start from; rejects when none of the folders you worked in is one. |
| `performance:hour` | ask | `performance.hour(fn)` | The last hour of the record, once, as `fn` subscribes. |
| `performance:hour-changed` | push | `performance.hour(fn)` | The same after each reading. |
| `performance:warnings` | ask | `performance.warnings(fn)` | Active high-CPU or growing-memory warnings on session child processes, once, as `fn` subscribes. |
| `performance:warnings-changed` | push | `performance.warnings(fn)` | The same whenever active warnings change. |
| `performance:stop-process` | ask | `performance.stopProcess(session, pid)` | Sends `SIGTERM` to a live child process owned by `session` (never MoonVane or Claude Code itself); rejects when the PID is not a stoppable child of that session. |
| `performance:open` | push | `performance.onOpen(fn)` | A high-usage OS notification was clicked, so the window shows Performance. |
| `performance:slow` | tell | none, the preload itself | The window stood still for 250 ms or more: for how long, how much of that it worked, the view it showed and how much was style and layout, for the [record](profile.md#performance). |
| `settings:open` | push | `settings.onOpen(fn)` | The application menu's Settings… was chosen, so the window shows Settings. Every other way there stays in the page. |
| `tour:open` | push | `onOpenTour(fn)` | The Help menu's Tour was chosen, so the window shows the Tour. Every other way there stays in the page. |
| `theme:toggle` | ask | `toggleTheme()` | Flips the theme to the one not showing and saves it. |
| `window:drawn` | tell | `drawn()` | The window shows what it opened on, so main reads what only fills in rows and starts the other sessions that come back. |
| `window:control` | ask | `controlWindow(action)` | Closes, minimises or toggles maximise on the main window, for platforms where MoonVane draws the traffic lights. |
| `window:side-button` | push | `onSideButton(fn)` | A side button of the mouse was pressed over the main window: `back` or `forward`. Main hears it, also over a drawing's frame, where the page can't. |
| `settings:get` | ask | `settings.onChange(fn)` | The settings, once. |
| `settings:changed` | push | `settings.onChange(fn)` | The settings again after each change. |
| `settings:set` | ask | `settings.set`, `zoom`, `removeRule`, `removeAlways`, `putAlways`, `forgetFolder`, `neverRead`, `readAgain`, `follow`, `clearRepoCheckout`, `bindKey`, `resetKeyMap`, and `stop`, `track` and `stopTracking` of `settings.gitHub` | Changes one setting; main checks each change. `zoom` steps `textSize` `in` or `out`, or puts it back with `reset`. `bindKey` gives a shortcut another key in `keys.json`, or its own back with `null`, and `resetKeys` gives every shortcut its own. |
| `settings:listen-for-key` | ask | `settings.listenForKey(on)` | A row of Settings › Keyboard or Vim waits for a key, so every press goes to the page: the application menu's keys do nothing, and main lets go of the key that works from any app. It ends with `false`, or when the page loads again. |
| `settings:open-keys` | ask | `settings.openKeyMap()` | Opens `keys.json` in the system's editor, writing the leader, hints and command line keys first when there is no file. |
| `settings:open-library` | ask | `settings.openLibraryFolder()` | Shows the folder your own surface templates are kept in, the profile's [`library`](profile.md), in the system's file manager, making it first when there is none yet. Settings › Surfaces names it from the snapshot's `libraryFolder`. |
| `settings:effort` | ask | `settings.effort()` | The effort Claude Code keeps for the default model, that model's name and the efforts it takes, for Sessions. |
| `settings:repos` | ask | `settings.repos()` | The repositories of the inbox's pull requests, your failed builds and the pull requests that the work items you opened link, for Accounts' per-repo opt out and local checkouts. |
| `settings:pick-repo-checkout` | ask | `settings.pickRepoCheckout(key)` | Opens the system folder picker to set the local checkout folder for an Azure DevOps repository; null when canceled. |
| `settings:projects` | ask | `settings.projects()` | Folders Claude Code worked in, with their own model and mode. |
| `settings:set-project` | ask | `settings.setProject(path, key, value)` | Sets a project's own model or mode, or with `newWorktree` whether its repository's new sessions start in a new worktree. |
| `settings:reveal-logs` | ask | `settings.revealLogs()` | Shows the log folder. |
| `settings:copy-diagnostics` | ask | `settings.copyDiagnostics()` | Copies the diagnostics. |
| `settings:about` | ask | `settings.about()` | The system's About panel. |
| `servers:list` | ask | `settings.servers.list()` | The MCP servers in Claude Code's files, without their keys, and the files that can't be read. |
| `servers:add` | ask | `settings.servers.add(server)` | Has Claude Code add the server a pasted text names. Main reads the text again, and takes only one of your projects as its folder. |
| `servers:remove` | ask | `settings.servers.remove(server)` | Has Claude Code remove one that is there. |
| `antigravity-servers:list` | ask | `settings.antigravityServers.list()` | The MCP servers in Antigravity's files (`~/.gemini/config/mcp_config.json`, `.gemini/mcp.json` and `.gemini/settings.json`), without their keys, and the files that can't be read. |
| `antigravity-servers:add` | ask | `settings.antigravityServers.add(server)` | Adds the server a pasted text names to `~/.gemini/config/mcp_config.json` or a known project's `.gemini/mcp.json`. |
| `antigravity-servers:remove` | ask | `settings.antigravityServers.remove(server)` | Removes one from Antigravity's global or project config file. |
| `plugins:list` | ask | `settings.plugins.list()` | The plugins Claude Code has, its marketplaces and how many more they offer. |
| `plugins:find` | ask | `settings.plugins.find(words)` | The best few of those for some words. |
| `plugins:add` | ask | `settings.plugins.add(id)` | Has Claude Code install one a marketplace offers, in every folder. |
| `plugins:turn` | ask | `settings.plugins.turn(plugin, on)` | Turns one on or off where it is. |
| `plugins:remove` | ask | `settings.plugins.remove(plugin)` | Uninstalls one where it is, and keeps what it saved. |
| `plugins:add-marketplace` | ask | `settings.plugins.addMarketplace(source)` | Adds a marketplace by its `owner/repo`, address or folder. |
| `providers:status` | ask | `providers.status()` | Checks installation, version and sign-in status for every known AI session provider (`claude`, `antigravity`). |
| `claude:account` | ask | `settings.claude.account()` | Who the active Claude subscription token signs in as, asked of Claude Code. |
| `claude:set-token` | ask | `settings.claude.setToken(token)` | Checks a pasted `claude setup-token` live with Claude Code, then encrypts and keeps it in `claude-token.json`. |
| `claude:clear-token` | ask | `settings.claude.clearToken()` | Removes `claude-token.json`, falling back to `~/.claude/settings.api-key.json` when present. |
| `claude:check-login` | ask | `settings.claude.checkLogin()` | Asks Claude Code whether its own login pays for a session. Rejects with why not, and says nothing of who it is. |
| `claude:connectors` | ask | `settings.claude.connectors()` | How many claude.ai connectors come with that login. |
| `devops:account` | ask | `settings.devOps.account()` | The Azure DevOps sign-in and how its last sync went. |
| `devops:sign-in` | ask | `settings.devOps.signIn(signIn)` | Signs in with a token and its organization, or the Azure CLI. |
| `devops:sign-out` | ask | `settings.devOps.signOut(drops)` | Signs out. While changes you approved still wait to go out it only says how many, unless `drops` is that many. |
| `devops:teams` | ask | `settings.devOps.teams()` | The teams whose sprint you can follow, yours first with their sprint and size. |
| `github:get` | ask | `settings.gitHub.onChange(fn)` | Whether MoonVane uses the GitHub CLI's sign-in, and how the last read went: who you are, how many pull requests are yours in each repository you track, and what failed or was left out. Once. |
| `github:changed` | push | `settings.gitHub.onChange(fn)` | The same again after each change. |
| `github:use` | ask | `settings.gitHub.use()` | Uses the GitHub CLI's sign-in from now on, or reads again with it. Refused, with what to do, when GitHub doesn't take it. |
| `github:repositories` | ask | `settings.gitHub.repositories()` | The repositories you can track, the last pushed to first. |
| `own-server:get` | ask | `settings.ownServer.onChange(fn)` | How your server is, once: its address and name, whether it is reached and paused, since when and why it can't be, its limits, and the repositories it has; null while you have none. |
| `own-server:changed` | push | `settings.ownServer.onChange(fn)` | The same again after each change. |
| `own-server:start` | ask | `settings.ownServer.start(cwd, task, mode, model)` | Run on your server: starts a session there with the task, in its clone of the folder's repository. Answers with the session's id once it is in the list. Main reads the repository itself, and refuses a folder that wasn't picked, dropped or worked in. |
| `own-server:home` | ask | `settings.ownServer.home(id)` | Has a session there go on here, in a worktree of your own clone, and ends it there. Answers with the id of the session it is then. Rejects with why it can't, and then it is still on the server. Asked again on the way, both get the one session. |
| `own-server:ask` | ask | `settings.ownServer.ask(ask)` | Has your server pause or go on, sign out of an account, delete a repository or change its limits, or say how it is: its accounts, its version and how often it had to start again. Rejects with why it doesn't. |
| `own-server:view` | ask | `settings.ownServer.view(size, word)` | Opens the server's own view in a terminal, on a word Settings has a button for, such as `clone`. Answers with the terminal's id for `terminal:show`, or that of the one that is open when no word is given or that one updates the server. Main makes the command, and refuses any other word. |
| `own-server:try` | ask | `settings.ownServer.tryNow()` | Tries to reach it at once, when it waits to. |
| `phone:get` | ask | `settings.phone.onChange(fn)` | Settings › Phone's steps, the code that is shown and the paired phones, once. Only for the main window's page, as are all `phone:`, `own-server:`, `settings:`, `servers:`, `plugins:`, `claude:` account and `github:` channels, and the `devops:` account ones. |
| `phone:changed` | push | `settings.phone.onChange(fn)` | The same again after each change. |
| `phone:look` | ask | `settings.phone.look()` | Looks at Tailscale and the address again. |
| `phone:offer` | ask | `settings.phone.offer()` | Shows a new code that pairs one phone within two minutes; rejects while the address doesn't work. |
| `phone:withdraw` | ask | `settings.phone.withdraw()` | Ends the code that is shown. |
| `phone:remove` | ask | `settings.phone.remove(id)` | Forgets a paired phone; its next request is refused. |
| `phone:open-tailscale` | ask | `settings.phone.openTailscale()` | Opens Tailscale's download page, or the one that turns on HTTPS for your devices, in the browser. |
