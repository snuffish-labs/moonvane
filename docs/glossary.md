# Glossary

The words MoonVane uses, one name per thing, in docs, UI text, code and tests ([AGENTS.md](../AGENTS.md) asks for
this under *Domain words*). Where a word names a view, the [design base](design/README.md) says what that view must
do.

| Word | Means |
| --- | --- |
| Another app | A program on the computer that Claude opens, sees, clicks and types in, once you allow it for the session. Not the running app. |
| Answer | What Claude says to one comment of your review of a session: that it fixed it, that it didn't, that it disagrees, or what you asked, with why and where to look. Review lists them under *Answers*, and you settle each ([decision 2654](decisions/2654-claude-answers-each-comment-of-your-review.md)). |
| Approval | A card that asks you to allow or deny something Claude wants to do, such as running a command. |
| Asked in the chat | Needs you's quiet group of questions Claude ended a turn with, as plain text or with its report, instead of with a question card ([decision 0064](decisions/0064-chat-questions-by-a-plain-rule.md)). One of a coordinator's session also stands under the coordinator's turn, and says *passed on by the coordinator* once it left the question to you. One the work can't go on without isn't quiet: it stands under *Your sessions* and counts ([decision 2624](decisions/2624-a-question-that-holds-up-the-work-counts-and-alerts.md)). |
| Band | What waits on you in a session, between its turns and the message box: an approval, a question, folder trust, a phase that is done or what a session asked as its turn ended ([decision 0046](decisions/0046-chat-in-two-sides.md)). |
| Board | One drawing on the redesign canvas. A UI change names its board and matches it ([decision 0013](decisions/0013-build-what-the-board-shows.md)). |
| Brief | The first message of a session a coordinator starts: what to do and which paths to keep to. The chat shows it as the coordinator's, not yours ([decision 0073](decisions/0073-moonvane-can-say-something-to-a-session.md)). |
| Bring home | Takes a cloud session's work to this computer: a worktree on its branch in the profile, and a session there that goes on with it. |
| Chapter | A part of a teammate's pull request that Claude groups for reading, with what it does, what to check and about how long it takes. |
| Checklist | What Claude set out to do in a session and how far it is, as Claude keeps it itself, on top of the turn it was last changed in. Its lines are *items*. Not a DevOps task, a background task or a plan's phase. |
| Choice | Something Claude settled for you that you could have wanted another way: what it chose, over what and why. It stands beside the checklist, under *Choices Claude made*. |
| Cloud session | A session that claude.ai runs on a clone from GitHub or Azure DevOps. MoonVane shows it as a row that takes its state from there alone, and its chat stays on claude.ai ([decision 1546](decisions/1546-cloud-sessions-show-their-state-from-github.md)). |
| Code view | The one frame every code block, snippet and file is shown in: a header with its name, line count, Copy, Wrap and Open, then the coloured code ([decision 0024](decisions/0024-shiki-code-view.md)). |
| Context rail | The column right of a teammate's pull request's diffs (⌘\\): the chapter you are in with its checks to tick, then for the file in view why Claude put it there, where its names are used in the pull request and its threads. |
| Command line | The line `:` opens in the status bar. It runs a command from a few of its letters. |
| Coordinator | A session without file tools that plans and watches a repository's sessions for you, or those of several repositories. A repository has at most one ([decision 0071](decisions/0071-a-coordinator-is-a-session-without-file-tools.md)). |
| Decided without you | What a coordinator told a session under your word or a standing rule, without asking you first. The session's chat labels it so, and the coordinator's lists it, with Take back ([decision 0078](decisions/0078-a-coordinator-acts-only-under-your-word.md)). |
| Demonstration | The Tour's showing of one feature: a few steps played in an example, each with one sentence under it. |
| Diffs | The part of a review that shows its files one under another, with their lines, comments and drafts. Beside it stand the file list and, in a pull request's review, the context rail. |
| Divider | The edge between two things you can resize, such as the sidebar and the view or two of a workspace's panes: drag it, move it with the arrow keys while it has focus, or double-click it to get the usual size back. |
| Draft | Anything Claude writes for someone else, such as a PR comment or a reply. Only you post it. |
| Drawing with code | A page with its own script that Claude puts on a surface as a `sandbox`, sealed off in a frame of its own ([decision 0095](decisions/0095-drawings-with-code-run-sealed.md)). |
| Drawing | A free picture Claude puts on a surface, written as SVG and drawn by MoonVane in role tokens ([decision 0094](decisions/0094-drawings-are-checked-svg.md)). |
| Earlier | Needs you's list of what left the queue: how each ask was answered, dismissed or expired, in which session. |
| Entry | One thing Needs you lists: a session's card, a mention, a failed build, a push to a review, the new comments on a pull request of your own, a question from a chat or what a coordinator decided without you. Each has a kind, says since when it waits and what it is about, and is called the same in the queue, the menu bar and its notification. The last two kinds are quiet: they stand in Needs you, and nothing counts them or tells you of them. |
| Example | The app itself, running on made-up sessions in a sealed frame inside the Tour. Nothing in it is yours, and it can't reach your work ([decision 1750](decisions/1750-the-tour-plays-the-app-in-a-sealed-frame.md)). |
| Feed | Live data MoonVane reads itself for an open surface, such as the folder's git status, without a turn for Claude ([decision 0045](decisions/0045-surface-feeds.md)). |
| Find box | What ⌘F opens at the top right of a pane: it finds text in that pane, counts and marks each match, and steps through them. |
| Finding | What a review skill says is wrong on a line of a pull request, or of what a session changed: how serious it is, whether the review verified it, what happens, the proof, the fix, and the comment its author would get. A session hands them in, and only you see them until you add one to your review, or have Claude fix it ([decision 2603](decisions/2603-a-review-skill-hands-its-findings-in.md)). |
| Finish review | The button at the right of a teammate's pull request's header, and the sheet it opens: your drafts, each with Jump and Remove, then your vote and Post ([decision 0035](decisions/0035-finish-review.md)). |
| First read | What Claude writes about a pull request that waits on you before you open it: a summary, where the risk is, the order to read the files in, suggested comments, and a walkthrough: the change explained in at most eight steps with the lines that matter. |
| Fix session | The session that works on your own pull request, on its branch in a worktree of MoonVane's clone; a reviewer's thread to fix is a message to it ([decision 0054](decisions/0054-your-own-pull-request-is-one-session.md)). It commits; only Push sends its commits to Azure DevOps ([decision 0023](decisions/0023-fixes-on-your-own-pr.md)). |
| Fixed key | A shortcut's key that can't be another, since it means one thing in every app or goes with others, such as ↵, or J and K. Settings › Keyboard shows it without a box. |
| Generated file | A changed file nobody reads line by line, such as a migration or a lock file. A review folds it under a row at the end and leaves it out of "n of m viewed" ([decision 0037](decisions/0037-generated-files.md)). |
| Group | A heading you make in the sidebar over workspaces you put under it, of any repository ([decision 2811](decisions/2811-your-groups-stand-over-the-projects.md)). A project's heading is no group: MoonVane makes that. |
| Handoff | What one phase leaves the next: goal, what's done, decisions and why, what didn't work, next steps, files to read first and open questions, plus what MoonVane checked itself. You can edit it; the next phase starts from it ([decision 0017](decisions/0017-handoffs-between-phases.md)). |
| Help | A ? on every part of a view after ⇧F1. Each says what the part does and links to its section of the guide ([decision 2876](decisions/2876-help-when-you-ask.md)). |
| Hint | A short label `f` puts on everything you can click; typing it clicks that thing ([decision 0016](decisions/0016-vim-style-keys.md)). |
| History | The view of past sessions (⌘H), to search, reopen or continue them. |
| Iteration | One push to a pull request, as Azure DevOps counts them. The Iterations tab compares two. |
| MoonVane | The desktop app. It runs every session and owns the chat, the cards and the window ([decision 0002](decisions/0002-kladler-orchestrates.md)). |
| Landing | A coordinator's tab with its sessions in the order to push them in, and why each stands there. Git works the order out, and you can change it and leave sessions out ([decision 0084](decisions/0084-the-order-to-land-in-comes-from-git.md)). Its button pushes them and opens their draft pull requests on GitHub or in Azure DevOps ([decision 2266](decisions/2266-landing-opens-pull-requests-on-github-too.md)). |
| Library | The view of every surface template on its shelf, as a list or as pictures, where you rename, copy, move or delete one and say whether Claude is told of it. |
| Lane | A row's CPU or memory over time in Performance, on the same time as the rows over and under it. |
| Leader | Space in normal mode: it opens a panel of the keys that can follow it. |
| Looked at | A session is looked at while the focused window shows it. Its row counts what changed since you last did ([decision 0066](decisions/0066-looked-at-a-session.md)). |
| Lands on | The branch a branch's work goes into, which the merge forecast compares with: the repository's default branch until you pick another, or none, in a session row's right-click menu ([decision 2101](decisions/2101-you-say-where-a-branch-lands.md)). |
| Merge forecast | Whether a session's folder would merge with another session's, or with the branch it lands on as last fetched, if merged now, asked of git at each turn's end. A row says "Would conflict with" when not ([decision 0068](decisions/0068-forecast-merges-between-sessions.md)). |
| Mocha, Latte | The dark and the light theme of Mocka, MoonVane's look ([DESIGN.md](../DESIGN.md)). |
| Needs you | The queue of everything that waits on you, from every session: questions, approvals and screens to review. |
| New plan sheet | The sheet, opened from home or a session, where Claude drafts a plan from a goal, or you write it by hand, then save it or start its phase 1. The plan is a new file in the folder's `docs/plans/`, out of git ([decision 0069](decisions/0069-where-written-plans-are-kept.md)). |
| New worktree | New session's choice (⌘T) that starts the session in a worktree of its own, on a new branch named after your message ([decision 1601](decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md)). |
| Normal mode | Focus is not in a text field, so single keys act instead of being typed. The status bar says which mode the keys are in, and VISUAL while code is selected in a review. |
| Notes | What the sessions of a repository learned, a line each, kept by its coordinator for the sessions it starts later. They order nothing ([decision 0083](decisions/0083-what-a-session-learned-is-a-note.md)). |
| On the side | A question about a session whose answer stays out of its conversation: *Ask on the side* (⌥↵) or `/btw`. |
| Overview | A coordinator's sessions in groups and the figures of its work, where a session's stage stands. MoonVane builds it from what it already knows, so it costs no tokens. A pull request's *Overview* is a tab of its review. |
| Overview ruler | The strip at the right edge of a review's diffs that stands for the whole file in view: its changes, threads, suggestions and drafts, and a band over the lines in sight. |
| Paired phone | An iPhone that may open MoonVane's page, after you typed or scanned a code from Settings › Phone, or from `pair` on [your own server](guide/run-sessions-on-your-own-server.md). Remove ends its access at once ([decision 1651](decisions/1651-the-phone-page-comes-from-moonvane-over-tailscale.md)). |
| Palette | The search ⌘K opens: sessions, cards, surfaces, commands and every setting. |
| Pane | One part of a workspace: a stack of session tabs, one of them shown. The Plan pane and `SurfaceStage` are separate panels inside a session. |
| Pane keys | Space w and a key, which focus, move, split or even out a workspace's panes, and v, s and t in the sidebar ([decision 0028](decisions/0028-pane-keys.md)). |
| Paused | How a coordinator stands while a session of its is queued and your plan's 5-hour window is too full for a new one to start, or while it and its sessions have cost the day's dollars. Its running sessions go on, and it does too, but for the dollars it sleeps until midnight or until you write ([decision 0087](decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| Peek | A small read-only window over a pull request's diff with the code around a name's definition. Rest the pointer on the name, or press gd ([decision 0049](decisions/0049-search-the-clone-for-definitions.md)). |
| Performance budget | The most a measured number may be, such as startup time, memory per session or the window's JavaScript size, kept in `perf-budgets.json`. CI fails when a number goes over its budget ([decision 0021](decisions/0021-performance-budgets.md)). |
| Phase | One part of a plan, run as a session of its own. A phase ends with a handoff. |
| Phase done card | The card a session shows when Claude says its phase is done, with MoonVane's checks and the handoff to review. After the last phase it says the plan is done. |
| Place | What the lists can be narrowed to with the switch in the title bar: a repository on GitHub, a project in Azure DevOps with its repositories, or a folder's repository on neither ([decision 2218](decisions/2218-one-place-for-the-whole-window.md)). |
| Plan | A piece of work run as a chain of phases, read from the headings of `plan.md`. |
| Plan pane | The pane beside a plan's session that lists its phases, read from the plan file, with this session's marked. |
| Plan strip | The bar above a session with the context meter, which opens what fills the context, and, in a plan's session, the plan's name and which phase it is on. |
| Preview, Markdown | The two ways a longer text you write shows, switched under the field with ⌘/: as it will be read, or as its marks. You can write in both ([decision 2240](decisions/2240-markdown-is-edited-as-it-looks.md)). |
| Proposal | The card on which a coordinator lists the sessions it would start, each with its brief, branch and paths. Nothing starts until you press Start. |
| Pull key | What names one pull request in the PR inbox: its organization, repository and id. Every operation on a pull request takes one. |
| PR inbox | The Pull requests view (⇧⌘P): what to review next and why, your own pull requests, and all active ones. |
| Question card | A card where Claude asks you to pick between options. No option is picked for you. |
| Queued | How a session stands that you started for a coordinator and that waits for a free place, for the next day's dollars or for the 5-hour window to reset. It has a brief but no worktree, and MoonVane starts it at its turn ([decision 0087](decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| Read-only session | A session whose Claude can only read: Read, Grep and Glob, a tool that suggests a comment, none of the folder's settings or memory, and a mode that can't change. For a teammate's pull request ([decision 0050](decisions/0050-review-is-a-read-only-session.md)). |
| Reading | How much CPU and memory MoonVane's parts and each session used at one time, with all they started. One is kept every 30 seconds ([decision 2452](decisions/2452-moonvane-keeps-what-it-uses.md)). |
| Receipt | What Claude did in a turn, in groups: Changed, Ran, Asked and Read, with results. The checklist and the choices stand over it. |
| Report | What a session a coordinator started tells it in one tool call: what it did, what is left and what it learned. It marks nothing done. |
| Result line | The title of a finished turn: the first paragraph of Claude's last reply, when it is short. |
| Review skill | A skill of your team's or your own that reviews code, such as `/team-review`. The Reviews panel (⇧R) in a pull request's review lists those in your folder of the repository and in `~/.claude`, starts one as a session there, and shows how it goes. In a session's chat they stand under Claude's last answer once it changed files, for its own changes ([decision 2653](decisions/2653-a-review-skill-runs-in-your-own-folder.md)). |
| Right-click menu | The menu a right-click (or ⇧F10, or the Menu key) opens on a row, a diff line or a code block: a Mocka menu with a header, a title line or nothing on top. Text fields, links and images get the native menu instead ([decision 0029](decisions/0029-right-click-menus.md)). |
| Review | Reading what Claude changed, in the Review tab, or a teammate's pull request, in the PR inbox. |
| Route | Where the window is: the view it shows, and where you are in each. A row, a key, a notification and ⌘K each go to one, and a view you come back to is as you left it. |
| Run as phases | Running a plan file one phase per session: MoonVane reads the phases from its headings and checkboxes and starts a session on the first not done. On home it is in the menu of where a session runs, and lists the folder's unfinished plans; from a session it opens *Run a phase*, which can run the phase in that session. |
| Rail | The sidebar folded to a 52px strip of icons and status rings: with ⇧⌘B or its edge, and always in a window under 960px ([decision 0081](decisions/0081-the-rail-at-any-width.md)). The *context rail* is another thing. |
| Run in cloud | The row in New session's menu of where it runs that opens claude.ai with the task filled in, in place of starting a session on this computer. Only for a folder whose origin is on GitHub or Azure DevOps. |
| Run on north | The row in New session's menu of where it runs that starts the session on your own server, here named north. Only for a repository the server has a clone of. |
| Running app | Your project's own app beside a session's chat, in the stage's App tab: the servers its `.claude/launch.json` names, and the page of one of them. |
| Scheduled | A session that starts by itself at a time you picked, once or on some days of the week, while MoonVane is open. Each time it starts is a *run*, a session of its own ([decision 2434](decisions/2434-a-scheduled-run-asks-before-it-sends.md)). |
| Screen | Legacy term for a view Claude opens beside the chat; now rendered natively as a Surface ([decision 0033](decisions/0033-agui-dsl-surfaces.md)). |
| Session | Claude Code working in one folder. Sessions run in a shared host process apart from the window ([decision 0030](decisions/0030-shared-session-host.md)). |
| Slow moment | 250 ms or more in which MoonVane, or only its window, stood still, so that nothing you did had an answer. |
| Signed-in person | Who MoonVane reads Azure DevOps as: the kept sign-in's account, which `az login` can change without a new sign-in. What was read for one is never shown to, or sent as, another. |
| Shelf | Where surface templates are kept. The project's shelf is the folder's [surface kit](reference/dsl-surfaces.md); your own is `library` in the [profile folder](reference/profile.md), and every session is told of it. |
| Template draft | A surface template you are still making: what you asked for, the surface drawn so far and the data to try it with, kept in the [profile folder](reference/profile.md) from the first sentence, with no name and no shelf. You and Claude make it in a session of its own, and what Claude draws there is kept in it. The Library's Drafts shelf lists them. It can also be a change to a template you have, which saving it puts in that one's place. It is no template until you name and save it, and it isn't the Draft that only you post. |
| Spark (Crescent Vane) | MoonVane's icon (a crescent moon cradling a directional vane dart) and the shape of its spinners ([decision 0039](decisions/0039-crescent-vane-and-moonlit-orbit.md)). Moonlit orbit is the working spinner by default; Settings can pick another. |
| Section | The `card` or `part` of a shared surface that one subagent owns and may patch ([DSL surfaces](reference/dsl-surfaces.md#shared-surfaces)). |
| Stage | The pane beside a session's chat where MoonVane renders DSL surfaces (`SurfaceStage`). |
| Status ring | The mark that shows a session's state: waiting, working, done or idle. Before a file in a review's list it marks the file viewed: idle, done, or waiting when the file changed since. |
| Standing rule | A case you decided for good, typed on a coordinator's Rules. Every coordinator of that repository may act under it until you remove it, and only you add or remove one ([decision 0092](decisions/0092-standing-rules-are-yours-alone.md)). |
| Step | One item of the [build plan](design/plan.md). One PR does one step, or one named part of it; a big feature's PRs are [combined to land](development.md#land-a-big-feature-in-a-few-prs). |
| Sticky scroll | The line under a file's stuck header in a review that names the class and method around the top line, each a link to where it starts. |
| Suggested change | Code a review comment proposes for the lines it is on, written in a `suggestion` block (⌘G) and shown as a mini diff. Azure DevOps offers the author to apply it. Not Claude's *suggested comments*, which are drafts Claude writes for you. |
| Surface | An interactive native view Claude opens over AG-UI using `@moonvane/dsl` ([DSL surfaces](reference/dsl-surfaces.md)). |
| Take back | Ending a message a coordinator sent without you. Your word for it ends, or the standing rule covers nothing more there, and the session is told to do nothing more on it. What it did stays ([decision 0078](decisions/0078-a-coordinator-acts-only-under-your-word.md)). |
| Surface kit | A project's own surface tokens, macros and templates, in its `.moonvane/surfaces/` ([DSL surfaces](reference/dsl-surfaces.md)). |
| Surface macro | A piece of a surface that a project's kit gives a name, so that Claude writes the name and its values instead of the whole piece ([decision 0047](decisions/0047-surface-macros.md)). |
| Surface template | A surface you saved to start from again, as a file on a shelf with a name and when to use it. Claude is told of it in new sessions unless you turn that off ([DSL surfaces](reference/dsl-surfaces.md#slots-persistence-and-replies)). |
| Surface token | A value a project's kit gives a name, such as a colour, for Claude to use in its surfaces. |
| Terminal | Your own shell in a session's folder, under its conversation. Only you open one and type in it ([decision 2410](decisions/2410-terminals-run-in-a-process-of-their-own.md)). *Back to CLI* is another thing: it goes on with the session in your terminal app. |
| Tile | One group of content in a surface, on its own tone and without an edge. A tile never holds a tile ([decision 0057](decisions/0057-surfaces-in-tiles.md)). |
| Tour | The view that lists every feature MoonVane has and demonstrates each one, in the sidebar's place as Settings is. |
| Turn | One message of yours and everything Claude does until the next one, with how it ended: done, stopped or an error. |
| Word | Something you typed to a coordinator that it may act under, quoted from your own message. MoonVane checks the quote, and the word ends with the work ([decision 0078](decisions/0078-a-coordinator-acts-only-under-your-word.md)). Your answer to a question the coordinator asks you itself is one too ([decision 0086](decisions/0086-a-coordinator-asks-and-your-answer-is-a-word.md)). |
| Works in | The folders of a session. In New session's folder menu and in the session menu: the one it starts in, and under *Also works in* those you ticked, whose files Claude gets but not their settings ([decision 2412](decisions/2412-another-folder-gives-its-files-not-its-settings.md)). Over a coordinator it is a strip, in the plan strip's place: each folder it works in, with its branch, remote and how many worktrees its sessions have there. Add a folder has it work in one more repository ([decision 0093](decisions/0093-a-coordinator-works-in-several-repositories.md)). |
| Wake | A message MoonVane sends a coordinator by itself, with what happened in the sessions it started. Besides a message of yours it is the only thing that gives a coordinator a turn ([decision 0077](decisions/0077-moonvane-wakes-a-coordinator-with-facts.md)). |
| Workspace | One row of the sidebar: a layout of panes, side by side or one above the other, each a stack of session tabs. One session alone is a workspace too. Kept across launches ([decision 0026](decisions/0026-workspaces.md)). |
| Worktree | A second checkout of a repository, with its own folder and branch and the same history. MoonVane keeps those it makes in the profile, and never removes one you made ([decision 0072](decisions/0072-worktrees-for-a-coordinators-sessions.md)). |
| Your PR | The author view of a pull request you opened: the reviewers' threads, each with a next step, its checks, and the reviewers' votes. |
| Your side | The part of the chat on your colour: your words with how the turn went under them, and the message box. The rest is Claude's side. |
