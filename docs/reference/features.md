# Features

Every feature MoonVane has, from `FEATURE_GROUPS` in `src/renderer/tour/features/`, the same list the Tour shows. How to
use them is in the guide, which the [docs index](../README.md) lists.

Keys are written for the Mac, as they are until you change them. On other systems see
[Keyboard shortcuts](keys.md). A feature's *Needs* is what it wants beside a folder to work in and your Claude sign-in.

`tests/docs/features-reference.test.ts` fails when this page and the list disagree.
`tests/renderer/tour/features.test.ts` fails when the app has a key, a command, a setting or a view that no feature
claims.

## Starting a session

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| New session | One screen starts every session: write what it should do, or press ↵ while the box is empty to open the session first, and pick the folder, the mode, the model and where it runs. Claude Code starts as you write, so it is ready when you send. | The + beside WORKSPACES in the sidebar, or “new” in ⌘K. | ⌘N · ⇧⌘N · Space S | |
| Pick a recent folder | The folder in the message box opens a list of the folders Claude Code worked in. The first four have a number. | The folder in the message box on New session. | ⌘O, then 1–4 | |
| Work in more folders | Tick other folders, and Claude reads and changes files there too. It takes only their files, never their settings. | The boxes in the folder's menu on New session. In a session that runs already, Works in, in the session menu. | ⌘O, then Space on a folder | |
| Start on a schedule | A session starts by itself, once or on the days you pick, while MoonVane is open. What it may not do by itself waits in Needs you. | The clock beside Send on New session. What is scheduled stands under your workspaces. | | |
| Resume a CLI session | Go on here with a session you ran in a terminal. History opens with every one Claude Code knows. | Resume a CLI session, in the folder's menu on New session. | ⇧⌘O | A session from the CLI. |
| Start in the shown session's folder | Opens New session with the folder of the session you are looking at. | New session in this folder, in a session row's right-click menu. | ⌥⌘N | A session. |
| Start in a new worktree | The session gets a folder and a branch of its own, so two sessions in one repository don't change each other's files. | Where it runs, in the message box on New session, then New worktree (3). | ⌘T | A git repository. |
| Always a new worktree, per project | New session then has New worktree picked in that project. You can still pick another for one session. | Settings › Projects. | | A git repository. |
| Branch a worktree from main | Start a new worktree from the latest default branch instead of HEAD, run a new plan's phases in a worktree, or switch your folder to a past session's branch from History. | The branch base picker beside New worktree on New session, Start in a new worktree in the New plan sheet, or Switch folder to branch in History. | | A git repository. |
| Start from a work item | New session opens with the item's folder and task filled in, and says what Claude gets to read of it. | S on an item in Work or on its page, or ⌘↵ on an item in ⌘K. | S · ⌘↵ in ⌘K | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Fix a failed build in a session | Starts a session that has the cause as Claude read it, the log and the branch. | Fix in a session, on the build's card in Needs you or on its row in My work. | ⌘↵ on the card · S on the row | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Continue the folder's last session | Goes on with the last conversation in the folder, with how it ended shown beside the button. | Continue, under the message box on New session. | | An earlier session in the folder. |
| Review files not committed | Opens the changes that are already in the folder, before you ask Claude for more. | Review, under the message box on New session. | | A git repository with files not committed. |
| Starters | Three suggestions that fill the message box, for you to change and send. | The three buttons under an empty message box. | | |
| Start from a template | The three templates you used last stand where the starters do. The session's surface starts from the one you pick. | Under New session's message box, once you have used a template. Its chip on the message box takes it off again. | | |
| Drop a folder to start in it | New session opens with the folder you dropped. | Drag a folder from your file manager onto the window or the sidebar. | | |
| Trust a folder | Lists the hooks, MCP servers and CLAUDE.md a folder would load, before it loads them. You can start without them. | A card on the first session in a folder with settings of its own, and on your own pull request's page. | ⌘↵ trusts and loads | A folder with Claude Code settings. |
| Setup checks | Says whether Claude Code is found and signed in, whether sessions can start and whether alerts reach you. | The foot of the sidebar, while New session shows. | | |
| Use another provider | Start a session on Antigravity (agy) or Claude Code from the grouped Model menu, or switch your default provider in Settings › Accounts. | The Model menu on New session, or Settings › Accounts › Default provider. | | Antigravity CLI (agy) signed in for Antigravity sessions. |

## In a session

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| The conversation in two sides | Your words stand at the left and what Claude did at the right, one row per turn. | Any session in the sidebar. | | |
| What a turn did | Each turn says what it changed, ran, asked and read. Every step, with all that came back, is a click away. | Under each turn. | J / K next or previous step · N next failure | |
| Checklist and choices | Work in several steps has a list on top of the turn that follows it. Beside it are the choices Claude made for you. | On top of a turn, by itself, when the work takes three steps or more. | | |
| Message box | Write to Claude, and bring back what you sent before with the arrow up. | The foot of a session. | ⌘L · Space M · ↵ sends · ↑ ↓ earlier messages | |
| Slash commands | Lists Claude Code's commands and your skills as you type. | / anywhere in the message box, in a session and on New session. | / | |
| Name a file with @ | Finds a file or folder in the session's folder by a few letters, the ones Claude changed first. Claude reads what you name. | @ in the message box, in a session and on New session. | @ | |
| Run a command in your own shell | Runs in the session's folder and shows what it printed. Claude can read it too. | ! and the command, in the message box. | ! | |
| Attach files | A file goes to Claude by its path, as a chip in the message box that you can take off again. | Attach files under the message box, or drop or paste a file on it. | | |
| Draw on a pasted image | Paste a picture, then mark on it what you mean. Claude gets the drawn one. | Paste an image in the message box and click it. | ⌘V · P pen · A arrow · ⌘↵ done | |
| Queue a message | What you send while Claude works, or while Claude Code starts, waits over the message box. Send now puts it in the running turn and closes what waits for you, Delete drops it. | Send a message during a turn. | | |
| Stop Claude | Ends the turn where it is. What Claude did so far stays. | Stop, under your words while Claude works. | ⌘. | |
| Rewind to here | Takes a message and all after it out of the conversation, and puts its text back in the message box. When files have changed since, it asks which of them go back too. Copy stands beside it. | Point at one of your messages, or right-click it. | | |
| Remove a turn | Takes one turn out of the conversation and out of what Claude knows, and keeps those after it. Files it changed stay as they are. | Right-click a turn's row, or your message in it. | | |
| Note on selected text | Quote a part of the conversation and write what you think of it. Notes go with your next message, or by themselves. | Select text in a turn, then Note. | Q · ↵ adds it · ⌘↵ sends it now | |
| Folded older turns | An older turn is one line that says how it went. Jump to latest brings you back to the newest. | Click a folded turn; Jump to latest shows over the message box when a turn ends below the ones you read. | | |
| What waits on you, in the session | An approval, a question or a folder to trust stands over the message box until you answer, wherever you scroll. What you write instead denies an approval and closes a question. | Shows by itself when Claude asks. | ⌘↵ allows | |
| Allow a kind of call for good | Always on an approval lets later calls of that kind go without one, in every session in the repository. For a command you pick how much it covers. | Always on an approval. Settings › Permissions changes it or takes it back. | | |
| Model, effort and mode | Change them for this session only. Reset to my settings takes them back. | The session menu, at the right end of the status bar. | | |
| Compact context | Has Claude Code sum up the conversation, so there is room to go on. The chat says so while it runs. | The session menu. | | |
| What Claude goes on from | Where a conversation was compacted, a row opens the summary Claude goes on from. What came before stays above it. | Click Compacted in a session's chat. | | |
| Rename, mark done, archive | Give a session a name of your own, say that it is finished, or take it out of the sidebar, which asks first while Claude works. History can reopen it. | The session menu, or a session row's right-click menu. | ⌘R · ⌘D · ⌘⌫ | |
| Back to CLI | Copies the command that goes on with the conversation in a terminal, and archives the session here. | The session menu, or a session row's right-click menu. | ⇧⌘E | |
| Context meter | Says how full the conversation is, with a mark where Claude Code compacts by itself, and lists what fills it. | Click Context over the session. The session menu's button at the status bar has the percent too. | | |
| Subagents | Each one Claude starts says what it does and what it came to, and can be stopped by itself. | The rows under Asked in a turn; the pane beside the chat lists them all. | ⇧⌘A · Space A · ⌘. stops all | |
| The running app | Starts your project's own server and shows its page beside the chat, so you see what Claude changed. Claude can look at it, use it and read its console too. Only addresses on this computer open there. | App in the title bar, beside Review. | ⇧⌘L · Space V | |
| Let Claude use another app | Claude opens, sees, clicks and types in an app on your computer, such as one you built and want tested. You allow each app by name, and its window shows beside the chat while Claude works in it: a picture on a Mac, and what it holds in words on Linux. | Ask Claude for it in a message, such as "Try it in Calculator". | ⌃⌥⎋ stops Claude, from any program | On a Mac, MoonVane installed as an app and two permissions that macOS asks for. On Linux, a desktop that gives MoonVane the key that stops Claude, such as GNOME 48 or later. |
| See the app live on Linux | While Claude uses another app, share its window and see it live beside the chat, in place of what Claude reads in it. It shows only when that is surely the window Claude uses. Claude doesn't get the picture. | Share its picture, above what Claude reads in the app. | | GNOME, as other desktops don't say which window you picked, and GStreamer with its PipeWire part. |
| Ask on the side | Ask about the session without a turn in it: the answer stays out of the conversation, and Claude goes on with its work. Ask more about it there, put it in your message, or move it beside the chat, where all you asked on the side stands. | Ask on the side in the message box, or /btw and your question. | ⌥↵ | |
| The terminal | Your own shell in the session's folder, under the conversation, for what asks you for something: a sign-in, git add -p, a new project's questions. It goes on while it is folded. Claude can't type in it, and reads it only when you give it what it shows. | Its key, or Open the terminal in the palette. | ⇧⌘T · Space C | |
| MCP servers | Says whether each of the session's MCP servers works, and why not. Try one again, sign in, turn it off, look through its tools, or add one. | MCP at the status bar, beside the model. | ⇧⌘M | |
| Whether tests ran | A session that is done says whether tests ran after its last edit, and how they went. MoonVane counts it itself. | The session's row in the sidebar. | | |
| A session marks itself done | Once Claude says all is finished, nothing waits and nothing is left to commit or push, its row says Done. | Happens by itself. | | |
| Open PR | Opens a draft pull request from the branch a session pushed, once you have read its title and description. After that it says how the pull request is doing, and once it is merged the session is marked done. | Open PR over the session's conversation. | | A branch on GitHub or in Azure DevOps, and your sign-in there. |
| A turn that broke | A band says what happened and what you can do. A session that stopped can be started again. | On top of the turn that an error ended. | R starts it again | |
| Images in an answer | A screenshot or another image on your computer that Claude names shows in its answer. Click it for full size. | Ask Claude for a screenshot. Right-click an image to copy it or its path. | | |
| Code blocks | Wrap one, open it large or copy it. | The buttons on a code block's head, or right-click it. | W wraps · ↵ opens it | |

## Answers on the stage

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Surfaces | Claude shows what can be shown, such as a list, a comparison, a flow or numbers, beside the conversation. | Claude opens them. Earlier ones stay in tabs. | | |
| Pick an option | Pick one, or take the one Claude recommends, and send it. Nothing is picked for you. | On a surface that asks you to choose. | 1–9 · ⇧R · ⌘↵ sends | |
| Mix and score options | Take parts of several options, or score each on what matters to you. | On a surface that offers it. | | |
| Open questions | Each question on a surface takes its own answer: Answer, Do that, or Say something else. | On a surface with questions. | | |
| Comment on a surface | Point at a part to write a comment on it, pin it or change its words. All of it goes with your reply. | Comment, in the surface's toolbar. | | |
| Tables, charts and code | Sort and filter a table, read a chart or a diagram, open a folder tree, and comment on a line of code. | On a surface that has one. | | |
| Drawings | Claude draws what you ask about, still or moving, with buttons to try. | Ask for a drawing in your own words. | | |
| Drawings with code | A small page that computes, such as a simulation with sliders. It is sealed off from the network and your files. | Settings › Sessions › Drawings with code, then ask for one in a new session. | | Drawings with code on. It is off at first. |
| Live feeds | A surface can follow git, a diff's totals, a pull request's checks or background tasks as they change. | On a surface with a feed; Refresh reads it at once. | | |
| Beside its earlier version | See a surface as it was, as it is, or what changed between the two. | Previous, Current and Diff in the surface's toolbar. | | A surface Claude has changed. |
| Pin a surface as a pane | A pinned surface stays in sight while others come and go on the stage. | Pin in the stage's header. | | |
| Show or hide the stage | Give the conversation the whole width, bring the stage back, or go to the next surface. | Hide stage and Show stage; “surface” in ⌘K. | | |
| Save as template | Keeps a surface under a name, with when to use it, for this project or for every one of yours. | Save as template, under the surface. ↵ saves from its sheet. | | |
| Library | Every surface template you kept, on its shelf: a project's own, or yours in every project. Look through them as a list or as pictures, rename, copy, move or delete one, and say whether Claude is told of it. Macros and Tokens show what a project's kit has beside them. | Library, in the sidebar. Whole Library on the stage's Templates tab, All in the Library under New session's message box and Open the Library in Settings › Surfaces go there too. | ⇧⌘Y · V list or pictures · / search · F2 rename · ⌘⌫ delete · ↵ use in a new session · ⌘↵ use in the last session | |
| Make a template | Makes a surface template in a talk with Claude, from a sentence on what it should show or from a surface you already have via Start from a surface (previewing it on the right, with Put mine back if you already had a drawing). You see it drawn, try it with other data and can change its source. It is a draft until you name and save it, kept as you go on the Library's Drafts shelf. The view and the draft's session show the same draft and talk, and Start over begins another. | New template, in the Library; “make a template” in ⌘K. Your drafts are under Drafts there, and a right-click on one opens, saves or deletes it. | ⌘↵ ask Claude · ⌘S name and save · Esc finish later · ⇧⌘Y from the draft's session to the view | |
| Change a template | Opens a template you kept as a draft: change its source beside its picture, with a mistake named on its line, or ask Claude to change it. Save puts it in the template's place, and what that held goes to the system's trash; if the file changed outside MoonVane meanwhile, both versions show side by side as pictures so you can keep yours, theirs or both. Until then the template stays as it was, and the change waits in the Library's Drafts. | Edit, beside a template in the Library, or with a right-click on it there. More, on a card of the stage's Templates tab, has it too. | E · ⌘S save · ⌘↵ ask Claude · Esc finish later | A template you kept, of a project or your own. |
| Use a template here | Asks Claude for a surface that starts from a template, the project's or your own, with what this session is about. | The Templates tab on the stage, or /templates, ⇧⌘G, “Open Templates on the stage” in ⌘K, or :templates even before the session has a surface. ↵ uses the marked one, and right-click uses one in a new session. In the Library, ↵ uses the picked one in a new session and ⌘↵ in the last session. | ⇧⌘G | |
| Copy a surface or its reply | Copies a surface's source, or the reply it would send, to paste somewhere else. | Copy DSL in the surface's toolbar; “copy surface reply” in ⌘K. | | |
| Maximize the stage or the plan | What stands beside the conversation takes all of the session's room until you restore it. | Maximize in its header. | ⇧⌘S · Space W F | |

## Needs you

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| The queue | Every question, approval and screen from every session waits in one list, least sure first. | Needs you in the sidebar. | ⌘0 · Space N | |
| Filter what waits | Show only questions, approvals, surfaces, plans, or what comes from Work or the cloud. | The chips over the list. | ⇥ · / | |
| Help on each part | Puts a ? on every part of the view. Each says what the part does, and opens its section of the guide. | “help” at the foot of a view, or in the status bar in a chat. | ⇧F1 · ⇥ next part · ↵ read more · G opens the guide | |
| Answer a card with keys | Go through the cards, pick an answer and send it without the mouse. | The keys stand under the list. | J K · 1–9 · ⇧R · ⌘↵ · S skips | |
| Mix the answers to a question | Tick two or more options on a single-choice question and ask Claude to propose new choices that combine them. | Mix answers in the question card's header, in Needs you, in the chat or on a phone. | M | |
| What an entry is about | What led a session to its question, the item a mention is on, or the lines a comment is on, beside the open entry. | At the right of the open entry in Needs you, in a window at least 2400 px wide. | | |
| Undo an answer | An answer from Needs you is sent at your next press, or after 8 seconds. U as that press takes it back. | Undo on the answered card. Settings › Needs you & alerts sets how long it waits when you press nothing. | U | |
| Go to the next card that waits | Takes you from any view to what waits, one card after the other. | “next” in ⌘K, or the key from any view. | ⌘J · Space J | |
| Asked in the chat | Questions Claude wrote as plain text stand as quiet rows. Only one a coordinator's session can't go on without is counted and alerts you. | After the cards in Needs you. | ↵ answers | |
| Mentions of you on work items and issues | Someone who names you in a discussion shows up here until you answer or say Not now. | After the cards in Needs you. | ↵ opens · X not now | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Failed builds on your branches | Says why a build failed as Claude read it from the log, with the lines around the error. | After the mentions in Needs you. | O opens the log · ⌘↵ fixes it | An Azure DevOps sign-in, or repositories you track on GitHub. |
| A push to a pull request you review | Says who pushed and how many of your threads the push answers. | Under Your reviews in Needs you. | ↵ opens the review | An Azure DevOps sign-in and a review you started. |
| New comments on your pull requests | What reviewers wrote on a pull request of yours, gathered in one card. | Under Your pull requests in Needs you. | ↵ opens it | An Azure DevOps sign-in. |
| A cloud session that asks you | Shows what Claude asked on its pull request. You answer on claude.ai. | Under the Cloud chip in Needs you. | ↵ opens claude.ai | A cloud session. |
| A coordinator's proposal | Read and change the briefs of the sessions a coordinator wants to start, and start them from here. | Under the Approvals chip in Needs you. | E edits a brief · P goes to the next picture · ⌘↵ starts them | A coordinator. |
| Decided without you | A quiet row says how often a coordinator wrote to its sessions since you last looked. | Under Quiet · not counted in Needs you. | | A coordinator. |
| Hand off or compact? | When a plan's session is about to compact by itself, Claude pauses until you pick a handoff or compact. | A card under the Approvals chip in Needs you. | | A plan run as phases. |
| Earlier: what left the queue | What was asked, how it ended and what you answered, for the last 30 days. A click shows what was said around it, a double-click opens its session. | Below everything that waits in Needs you. | | |

## Reviewing Claude's changes

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Review | What Claude changed in the folder, read like a pull request. | Review in the title bar of a session, or Review this turn on an approval. | ⇧⌘R · Space R | A git repository. |
| What to compare | This turn, Since I looked, Since my review, Whole session, Branch vs main or Not committed, and Since they parted while the work would conflict. | The scope picker on top of Review. | | |
| Diff since I looked | Opens Review on only what changed since you last had the session in front of you. | Diff since I looked, under the shown session's row. | D on a row that counts changes | |
| File tree with a filter | Find a file by a part of its name, fold folders, and hide the files you have viewed. | Left of the diffs in Review. | ⌘P filter · ↑ ↓ ← → | |
| Mark a file viewed | A file or a whole folder folds once you have read it, and gets a dot when Claude changes it after that. | Viewed on a file's head, or the ring before its name. | V | |
| Split, unified and wrap | Read a diff side by side or in one column, wrap long lines, and show the lines between changes. | Unified and Split over the diffs; Wrap on a file's head. | W wraps | |
| A cursor in the code | Move and select as in an editor. Every other use of the name under the cursor is marked. | Click in a diff's code. | ↑ ↓ ← → · ⇧ selects | |
| Comment on code | Write on a line, several lines or a few words. Comments wait as drafts until you send your review. | + beside a line, its number, or Comment once code is selected. | C or ↵ | |
| Ask Claude about code | Ask about a line or the code you selected. Claude answers under it, in the same conversation. | Ask once code is selected, or a line's right-click menu, in Review. | ⌘L | |
| Suggest a change | Write the lines as they should be. Claude gets them before and after. | Suggestion, in a comment box on new lines. | ⌘G | |
| Files that change while you read | The review stands still and says how many files have changed since. You load them when you are ready. | Show the newest, over the diffs in Review. | R | |
| Revert one change | Takes one hunk back out of the file, brings a deleted file back or removes a new one, once you confirm it. | Revert hunk on the hunk, or right-click one of its lines. | | |
| Change lines yourself | Change what Claude wrote where you read it. It is saved in the file, and Claude sees it like any other change. | Right-click a line in Review, then Change this line. | E | |
| Open in editor, copy a path | Open a file in your editor at a line, or copy its path or the line. | Right-click a file or a line in Review. | | |
| Overview ruler | The whole file as a strip, with its changes and your drafts. Press it to go there. | The diffs' right edge. | | |
| Changed images | A picture as it was beside how it is, with its size. | In the diffs, where Claude changed an image. | | |
| Generated files, folded | Lock files and migrations wait in a row of their own and don't count as files to read. | Generated, at the end of the file list. | | |
| One change at a time | Zen mode reads Claude's changes one by one with nothing around them, and sends your review at the end. | The key, in Review. | ⇧Z · Space Z · J K | |
| Approve or request changes | Sends all your drafts to Claude as one message, and starts Since my review anew. | The buttons on top of Review. | ⌘↵ · ⇧⌘↵ | |
| Have a review skill read what Claude changed | Start a review skill on a session's own changes. It reads them in a session of its own, and what it finds shows in the chat and on its lines in Review, with a tick for each. Go through them one at a time or all at once, and Claude fixes the ones you leave ticked. | The review skills under Claude's last answer, once it has changed files, and Findings in Review. | ↵ from a finding's tick has Claude fix the ticked ones · ⇧Z one at a time · in Review N next · A fixes · E edits · X leaves | |
| Claude's answer to each comment | Says for each comment whether Claude fixed it, didn't or disagrees, or answers it. You settle it or reply. | Answers, over the file list in Review, once you have asked for changes. | N · X | |

## Sidebar and workspaces

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Workspaces | Sessions you keep together share a row, and are laid out as you left them when you come back. | The rows under WORKSPACES. | ⌘1–9 · Space 1–9 | |
| The session above or below | Go through every session in the sidebar without the mouse, also those under a coordinator and in a group. | ⇧⌘J and ⇧⌘K, from anywhere in the window. | ⇧⌘J · ⇧⌘K | |
| What a session started | The review a skill makes of a session's changes, and the session you hand off to, stand under it in one line each, a step in for each level. Folded, one that needs you still shows. | The rows under a session's in the sidebar, and the arrow on it that folds them. | ← · → on the rows | |
| Panes side by side | Several sessions in sight at once, beside and over each other, each pane with tabs of its own. | Drag a session onto a pane's edge or its middle. | | |
| Pane keys | Move between panes, move a session to another, split one out or make them even. | Space, then W: a panel lists the keys that follow. | Space W, then H J K L · M · V · S · X · = | Vim keys on, and a session showing. |
| Place a session beside another | Puts a session beside, below or as a tab of the one you are looking at. | Place in this workspace, in a session row's right-click menu. | V · S · T on a row | |
| Maximize a pane | One pane fills the workspace until you restore it. The others go on meanwhile. | Maximize in the pane's tab strip. | Space W Z | A workspace with several panes. |
| Fold the sidebar | The sidebar becomes a rail of icons with a word for each session, and the view gets the room. | Fold sidebar in More, the menu at its foot, or drag its edge all the way in. | ⇧⌘B · Space B | |
| Resize the sidebar and panels | Give any part more room. The sizes are kept. | Drag an edge; double-click it to put it back. | ← → on a focused edge | |
| Sort workspaces | By where something last happened, or in your own order. | Sort, in the menu of the button at the WORKSPACES heading. | | |
| Group workspaces by project | A heading for each repository, and one for a branch that several sessions share. They fold. | Group by, in the menu of the button at the WORKSPACES heading. | ← → on a heading | |
| Groups of your own | Headings you make and name, over the workspaces you put under them, of any repository. They stay across launches. | Move to group, in a row's right-click menu. Then drag rows onto the group. | ← → · ⌥↑ · ⌥↓ on a heading | |
| Show only some workspaces | Lists only the sessions that work, that have unsent changes or that need you. What needs you is always listed. | Show, in the menu of the button at the WORKSPACES heading. | | |
| Fold away idle sessions | Those where nothing happened for a day stand under one line at the end of the list. Nothing is archived. | The line at the bottom of the sidebar's list, and Fold away idle for a day in the menu at WORKSPACES. | ← → on the line | |
| Clear sessions | Archive the sessions you are done with, all at once: finished ones, those you never used, and idle ones you tick. One that works, needs you, is pinned or has unsent changes is never listed. | Clear sessions, in the menu of the button at the WORKSPACES heading, and in the right-click menu of a session with others under it, then for only those. | | |
| Order workspaces by hand | Put the rows in the order you like, by dragging or with keys. The order is kept. | Drag a row up or down the list, or Move up and Move down in its right-click menu. | ⌥↑ · ⌥↓ on a row | |
| Pin a workspace | A pinned row stays on top, so its number stays the same. | Pin workspace, in its row's right-click menu. | | |
| Step into a workspace | Its sessions slide out beside the row, so you can open the one you want. | Point at a row that has several sessions. | L in · H out | A workspace with several sessions. |
| Files and commits left | Counts the files not committed and the commits not pushed in each session's folder. | The path line of each row. | | A git repository. |
| What changed since you looked | The lines and turns since you last had the session in front of you, and how many sessions moved. | Under a row's status, and at the WORKSPACES heading. | | |
| Merge forecast | Two sessions whose work would collide say so on their rows, with the file, before you merge. | “Would conflict with …” on a row; press it to see the file. | | Two sessions in one repository, each in a checkout of its own. |
| Lands on | Says which branch a session's work goes into, for the forecast to compare with, or that it isn't merged anywhere. | Lands on, in a session row's right-click menu. | | A session on a branch of its own. |
| Right-click menus | Rows, tabs, files, diff lines, code blocks, cards and messages each have one. | Right-click, or focus it and press the key. | ⇧F10 · Menu | |

## Plans, phases and handoffs

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Run a plan as phases | Each phase of a plan file gets a session of its own, so every one starts with room to think. | Where it runs on New session, then Run as phases (P); or Run as phases… in the session menu. | | A plan file, or New plan to make one. |
| New plan | Claude splits your goal into phases. You edit them, ask for changes, or write the plan yourself. | New plan (N), in Run as phases. | ⌘↵ drafts · ⌥↵ adds a phase · ⌘S saves | |
| Plan strip and Plan pane | Shows which phase the session is on and how the others went, with their tokens. | The top of a plan's session; click the strip for the pane. | | A plan run as phases. |
| Phase done | Checks the plan's boxes, the tests, what isn't committed and the pull request before the next phase starts. | A card over the message box when a phase is done. | | A plan run as phases. |
| Hand off | Claude writes what the next session needs to know. You edit it, and a fresh session starts from it. | Hand off in the session menu, or in the right-click menu of its row. | ⇧⌘H · ⌘S saves · ⌘↵ starts | |
| The next phase by itself | When a phase is done the next one starts on its own, asks you first, or waits. | Settings › Sessions › At the end of a phase. | | |
| A handoff when context fills | The meter turns and a handoff is suggested once a plan's session is as full as you say here. | Settings › Sessions › Suggest a handoff at. | | |
| Ask an earlier phase | Put one question to an earlier phase's session. Its answer goes to the session you are in. | Ask phase, on a handoff in History › Plans or opened from its session. | | A handoff. |
| Start again from a handoff | A fresh session starts from the same handoff, and the plan's own phases stay as they were. | A handoff in History › Plans. | ⌘↵ | A handoff. |
| Plans in History | Every plan with its phases, its handoffs and the tokens each took. | Plans, over the list in History. | | A plan that ran. |

## Coordinator

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Coordinate | A session that splits your work into others, watches them and keeps you out of what you have already settled. | Where it runs on New session, then Coordinate (2). | | A git repository. |
| Its proposal of sessions | A coordinator proposes sessions, each with a brief, the paths it owns and a branch. Nothing starts before you press Start. | A card in its conversation, and in Needs you. | E edits a brief · ⌘↵ starts them | A coordinator. |
| A session that runs in phases | For work too big for one session, or when you ask for phases, the coordinator proposes a session that runs as a plan. Each phase gets a new session, one after another, in the same worktree. They show as one row that says which phase it is on. | Ask the coordinator to do something in phases. They stand under the session's brief in the proposal. | E opens them to read and change | A coordinator. |
| A picture for a session it starts | The coordinator passes a picture you sent on to the sessions whose work it is about. You see who gets which before you press Start, and can leave one out. | Paste a picture in a message to a coordinator. It stands under the session's brief in the proposal. | P goes to the next picture · ↵ leaves it out | A coordinator. |
| Its sessions, each in a worktree | Each works in a folder and on a branch of its own, and tells the coordinator how it went. Type “open PR” or “merge it” to the coordinator, and it has the session do that once you allow it. | Indented under the coordinator's row in the sidebar. | | A coordinator. |
| Fold its sessions | Folds the sessions under a coordinator to its one row in the sidebar, which still counts how they do and says when one needs you. It stays so when you start MoonVane again. | The arrow on the coordinator's row in the sidebar. | ← · → | A coordinator with sessions. |
| Overview | Its sessions by what they need, and what they cost today. It uses no tokens. | Beside the coordinator's conversation. | | A coordinator. |
| Wakes | MoonVane tells the coordinator what happened in its sessions, a minute after. Between wakes it runs nothing. | “MoonVane woke it” in its conversation; click for all it was told. | | A coordinator. |
| Decided without you, and Take back | Lists what it told its sessions on your word, and which word. Take back ends that word, and asks first while the session works on it. | Under one of its turns; Take back undoes the newest. | U takes back the newest | A coordinator. |
| Rules | What it may settle without you: your standing rules, your words for this work, and what no rule can change. | The Rules tab over its conversation. | A adds a rule | A coordinator. |
| Reply to a session that asks | Answer a question the coordinator left to you, with one press where the session gave answers, or make a rule of it. | Under the coordinator's turn. | ↵ replies · ⇧R makes it a rule | A coordinator. |
| Notes | What its sessions learned about the repository, for the next ones to read. | The Notes tab over its conversation. | N writes one · E edits | A coordinator. |
| Landing | The order to push its sessions in, worked out from git, with why each stands where it does. Commit keeps what one left uncommitted. | The Landing tab over its conversation. | J K move a session, C commits | A coordinator. |
| Push and open drafts | Pushes each branch after the other, and opens a draft pull request for each on GitHub or in Azure DevOps. | The button on Landing. | ⌘↵ | A coordinator; GitHub or Azure DevOps for the pull requests. |
| Leave a session out | A session you untick on Landing stays on your computer, unpushed and without a pull request, until you tick it again. | The tick on its row on Landing. | | A coordinator. |
| Several repositories | One coordinator can work in more than one, such as an API and the site that calls it. | Add a folder, over its conversation. | ⇧A | A coordinator. |
| Its own questions | When two of its sessions would collide and nothing you said settles it, it asks you which goes first. | Over its message box, and a card in Needs you. | | A coordinator. |
| Start it again | When the coordinator or one of its sessions stops, it says how far it was and you start it again. | On the turn that stopped, or under the coordinator's turn. | R | A coordinator. |
| Queue and limits | How many sessions run at a time, how many turns each gets, and how much of your plan they may use. | Settings › Sessions › Coordinator; Raise for today, under its turn. | ⇧L raises it for today | A coordinator. |
| Back after MoonVane was quit | It says which sessions were cut off, and lets them go on where a rule of yours says so. | Its first turn once MoonVane opens again. | | A coordinator. |

## Cloud sessions

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Run in cloud | Opens claude.ai with your task and the repository filled in, so the work goes on with this computer closed. | Where it runs on New session, then Run in cloud (4, or 5 once you have a server of your own). | | A repository whose origin is on GitHub or Azure DevOps. |
| Cloud rows | Each cloud session says where it stands: Opened, Pushed, Asks you or Done. | First under WORKSPACES in the sidebar. | | A cloud session, and gh for its pull request. |
| The open cloud session | Your task, the commits and files Claude pushed, and what it last said on the pull request. | Its row in the sidebar. | | A cloud session. |
| Review its branch | Read what the branch changed, as in any review. You write to it on claude.ai. | Review, in the open cloud session. | ⇧⌘R | A cloud session that has pushed. |
| Bring home | Makes a worktree on its branch and starts a session there, to go on with the work on this computer. | Bring home, in a cloud session that has pushed. | | A cloud session that has pushed. |
| On Azure DevOps | A cloud session there says how it goes in its commits, so its row works the same. | Run in cloud, in a folder whose origin is on Azure DevOps. | | A token for Azure DevOps in your claude.ai environment. |
| Open a pull request… | Claude drafts the title and the description. Nothing is sent before you press Open pull request. | In a cloud session with a pushed Azure DevOps branch. | ⌘↵ opens it | A cloud session and an Azure DevOps sign-in. |

## Your own server

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Sessions on your own server | Runs sessions on a Linux server of your own, so they go on with this computer closed. They stand among yours, and you read, write, answer and review as in the others. | Settings › Your server, with the address you use after ssh. Then Where it runs on New session, and Run on your server (4). | | A server set up with moonvane --remote-control, that you reach over SSH with a key. |
| Bring a session home from your server | Has a session of your server go on here, with its conversation, its branch and the files that aren't committed. It gets a worktree of your own clone. | Where the title bar says its place, such as north · acme/shop-web, then On this Mac (2). Or Bring home in the right-click menu of its row. | | A server of your own that MoonVane reaches, and your own clone of the repository here. |
| Look after your server | Shows how your server is, also in Settings' list: its sessions, its accounts, its repositories and its version. You can pause it, sign it out and delete a repository there, once you have read what only the server has of it. Where you trust a repository's settings for good, its row says so and takes that back. | Settings › Your server. | | A server of your own that MoonVane reaches. |
| Limit your server | Picks how many sessions work on your server at the same time, how long they go on without you, and from which share of your plan's 5-hour limit nothing new starts. A session that has to wait says so on its row. | Limits under Settings › Your server, or moonvane --remote-control limits on the server. | | A server of your own that MoonVane reaches. |
| Your server's own view | Shows in Settings what moonvane --remote-control shows in a terminal on the server. Sign in, Clone, Read them and Update open it on that, so you needn't go to the server for them. | ⇥ on Your server in Settings' list, or Its view at the top of its page. | | A server of your own that MoonVane reaches. |

## Pull requests

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Pull requests by what's next | What to review now, what of yours needs you, what is ready to merge and what waits for others, each with why. | Pull requests in the sidebar. | ⇧⌘P · Space P | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Claude's first read | How many minutes each takes to review, and whether Claude found a likely bug or something worth asking. | The end of a teammate's row; point at the bars. | | What the list needs, and Claude allowed to read the code. |
| The picked one beside the list | What it does, what is new or in the way, how votes and checks stand, and what to read first. | Click a row. In a narrow window it opens under the row. | L opens · H closes | An Azure DevOps sign-in, or repositories you track on GitHub. |
| To its work item and back | Opens the work item a pull request is for, and from a work item its pull request in the list. A link to one comment or file goes on to it. | Click the work item beside the list, a pull request on a work item's page, or a link to either in a description or a comment. | Esc comes back | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Find, group and sort | Search by title, number, person or branch, group the list another way, and leave out what you don't want to see. | The field and View, over the list. | / · V · ⇥ steps the tabs | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Next one to review, and sync | Go to the next that waits for you, or read the list at once. | In the list, or the sync's own words over it. | N · R | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Stacked pull requests | One that builds on another stands right after it, and says which to review first. | “Review !n first” on a row. | | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Dependency updates together | Review those that passed in one go: each opens when you have voted on the one before. | Review n together, on Dependency updates. | ↵ | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Merge your own | Says who approved and what will happen, and merges once you confirm it. | Merge…, on one that is ready. | M · ⌘↵ merges | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Mark your draft ready | Says who will be asked for a review and what isn't pushed yet, and marks your draft ready once you confirm it. | Mark ready…, on one of your drafts. | M · ⌘↵ marks it ready | An Azure DevOps sign-in, or repositories you track on GitHub. |
| See a push after the approval | Says when someone else pushed to yours after it was approved, and shows only those changes. Then it is ready to merge again. | See the push, on your own under Yours, needs you, or when Merge asks. | ↵ · S when Merge asks | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Solve with Claude | Has Claude start on a conflict, a failed build or the comments on a pull request of yours. Nothing is pushed. | Solve with Claude, Find the cause or Draft answers, on your own. | S | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Start review | A teammate's pull request opens as a session of its own, where Claude can only read. | Start review, on a teammate's pull request. | ↵ | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Overview and walkthrough | Claude explains the change in at most eight steps, with the real lines and what is worth asking. | The review's Overview tab. | J K · ↵ · C · S · N | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Files by chapter or folder | Claude's chapters list the files in the order to read them. Folders lists them as they are on disk. | The review's Files tab, and the switch over its list. | / filters · ↑ ↓ ← → · V viewed | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Comment on a pull request | Write on a line, several lines or a few words, or suggest the lines as they should be. Only you see drafts, can edit them in place, and find them at their lines after a push. | + beside a line, or select code and press Comment. | C or ↵ · ⌘G suggests a change | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Start your team's review skill | Start a review skill on the pull request you are reading, follow its chat beside the code, answer what it asks there, and see what each one found. It runs as a session of its own in your folder of the repository. | Reviews in the review's header. | ⇧R · ↵ starts the one you used last | An Azure DevOps sign-in, or repositories you track on GitHub. |
| What a review skill found | Have your team's own review skill review a pull request in a session. What it finds shows here: on its lines, as a list beside the code, and as a report in a tab. | Findings over the review's file list, or its Findings tab, once a session has handed some in. | J / K · ↵ in the tab · N next · A adds · E edits · X drops | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Claude's suggested comments | Drafts only you see. Add one to your review, change it first, or drop it. | In the review's diffs, at the lines they are about. | N next · A adds · E edits · X drops | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Ask Claude about it | Ask about the whole pull request or the lines you selected, and turn the answer into your comment. | Ask Claude, in a review. | ⌘L · C makes it a comment | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Go to a file, symbol or line | Type a part of a file's name, @ and a function, or : and a line's number. | The key, in a review. | ⌘P · @ · : | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Peek at a definition | See where a name is declared without leaving the line, go there, or list where it is used. | Rest the pointer on a name in the diff. | gd · ↵ goes there · ⇧↵ lists uses | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Motions through the diffs | Go to the next change, thread, suggestion or file, and fold what you have read. | The keys, on the review's Files tab. | ]c ]t ]s ]f · [ back · zc zo · gg G | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Read one chapter | Only that chapter's files show, with what to check in it for you to tick off. | Read this chapter, at the top of the review's right rail. | ⇧C · ]] · [[ | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Context rail and file tree | The rail follows the file you read: why it stands there, where its names are used and its threads. Hide either for more room. | At the sides of the review's diffs. | ⌘\ rail · ⌘B tree | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Zen mode | Read one change at a time, in Claude's order, with nothing around it. | The key, in a review. | ⇧Z · Space Z · J K | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Settle threads | Reply, resolve or say won't fix, and have Claude say whether a push answers a thread. | The review's Threads tab. | J K · R · X · [ ] | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Compare two pushes | Pick any two and read only what changed between them. | The Iterations tab, in a review or on your own pull request. | F from · T to · ↵ · A all | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Review only what's new | Once you have voted, a new push opens with only what it changed. | Review what's new, on a pull request with a new push. | ↵ · A the whole one | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Finish review | Read your drafts once more, pick a vote and post it all. No vote is picked for you. | Finish review, in the review's head. | ⇧⌘↵ | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Post drafts it no longer asks for | When an open pull request stops asking you, your drafts can still go there as comments, without a vote. | Post n comments, in a review that no longer asks you. | ⌘↵ | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Work through comments | Each comment on your own pull request with a next step Claude suggests: fix it in a session, reply or push back. | Work through comments, on your own pull request. | ↵ · N · J K · R replies | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Your own, with or without Claude | Your own pull request opens to read and starts nothing. One key opens it with Claude started on its branch. | Start with Claude, on your own pull request, or its row in ⌘K. | ↵ opens · ⌘↵ starts | An Azure DevOps sign-in, or repositories you track on GitHub. |
| See what stops the merge | Each check on your own pull request, what stops the merge first. A failed build says why, and a session can fix it. | The Checks tab, on your own pull request. | J K · ↵ fixes | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Push fixes, tell the reviewers | Pushes what the session committed, then sets the tag Waiting for Reviewer, with no comment. | When you are done, beside the comments on your own pull request. | ⇧⌘R sets the tag or takes it off | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Link it to its work item | Offers to link a session's pull request to the item it is for and to move its tasks. Nothing goes before Send. | A card over that session's message box. Settings › Accounts turns it off. | | An Azure DevOps sign-in, and a session started from an item. |
| Pull requests in ⌘K | Find one by its title or its number and open it. | ! and a number or a word, in ⌘K. | ⌘K, then ! | An Azure DevOps sign-in, or repositories you track on GitHub. |

## Work items

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Connect Azure DevOps | Sign in with a token or the Azure CLI, and pick the team you follow. | Settings › Accounts, or Work in the sidebar before you have signed in. | | An Azure DevOps account. |
| Connect GitHub | Uses the GitHub CLI's sign-in, and reads your pull requests and issues in the repositories you tick. | Settings › Accounts, Use the GitHub CLI. | | The GitHub CLI, signed in with gh auth login. |
| My work | Your open items by what their state means, with what needs you on top. | Work in the sidebar. | ⇧⌘D · Space D | An Azure DevOps sign-in, or repositories you track on GitHub. |
| The picked item beside its list | Read an item, its tasks and the comment that waits for you without leaving the list. | Click a row, in a window with room for it. | | An Azure DevOps sign-in, or repositories you track on GitHub. |
| A work item's page | Its description, criteria, tasks, discussion and details. A long description folds by its headings. | Open, or double-click a row. | ↵ · → ← unfold and fold · D details | An Azure DevOps sign-in, or repositories you track on GitHub. |
| An item's history | Who changed what and when, with the lines that differ. | The button at the end of the details on its page. | H | An Azure DevOps sign-in. |
| Write in the discussion | A sheet shows all that is sent and who gets an email, before anything goes. | The field on an item's page, beside a list or in Threads. | R · ⌘↵ posts | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Name people and link items | Pick a person, a work item or a pull request from a list as you type. Each goes out as a link. | @, # or ! in a comment on a work item. | @ · # · ! | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Move an item | To another state, the next sprint or the backlog, once you have read what is sent. | Move, or the item's state on its page. | M | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Who has an issue, and its milestone | Tick everyone who is to have it, or pick another milestone, once you have read what is sent. | Assigned and Milestone, under Details on the issue's page. | A · L | Repositories you track on GitHub. |
| Edit an item's text | Change the title, the description or the criteria, and see the old beside the new before it is sent. | Edit beside each of them, on the item's page. | I | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Write with formatting | The text looks as it will be read while you write it, and only what you change is written anew. | Select words in a description, a comment or a handoff you write, or press / on an empty line. | ⌘/ | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Check the acceptance criteria | Claude holds each against the item's pull request, and says which are met and by what file. | Check the criteria, on an item's page. | C | An Azure DevOps sign-in, and an item with criteria and an open pull request. |
| Start with Claude | Starts a session on the item. While it is open the button goes to it, and the item's mark shows how it is doing. | On top of the details on an item's page, or in the panel beside a list. | S | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Sprint | What stands still, what moves and what is done in your team's sprint, and how far it is. | The Sprint tab in Work. | [ ] other sprints | An Azure DevOps sign-in. |
| The sprint as a board | The tasks in your team's own columns. Click one to see it beside them, and move it once you have read what is sent. | Board, over the sprint. | B · H L columns · J K tasks | An Azure DevOps sign-in. |
| Fold a column of the board | It becomes a narrow strip with its name and count, so the others get its room. Empty ones and what is done start that way. | The name of a column on the sprint's board, and the strip to open it again. | | An Azure DevOps sign-in. |
| Drag a card to another column | The task moves at once, and Undo takes it back. Columns that the team's process doesn't let it go to fade. | Drag a card on the sprint's board. | ⌘Z takes it back | An Azure DevOps sign-in. |
| Group and filter the sprint | By progress, person, epic or type, and only yours or only bugs. MoonVane remembers it for each team. | View, on the Sprint tab. | V | An Azure DevOps sign-in. |
| Have Claude suggest tasks | Claude splits an item the way your team splits others, or an issue on GitHub. You change them, and Create makes them. | Tasks, on an item without any in a coming sprint, or Add on an issue's page. | T · ⌘↵ creates them | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Threads | The discussions that wait for your answer, those where you wait for others, and the quiet ones. | The Threads tab in Work. | N next · X not now · PgUp PgDn | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Draft a reply with Claude | Claude writes an answer from the item and its code. Only you see it until you send it. | Draft with Claude, in Threads or on an item's page. | D · E edits | An Azure DevOps sign-in, or repositories you track on GitHub. |
| A long discussion summed up | Claude puts the earlier comments in a few sentences. You can still read them all. | On top of a discussion with more than ten comments, in Threads. | P shows them all | An Azure DevOps sign-in, or repositories you track on GitHub. |
| All items | Every open item of your team's project, with a search that finds done ones too. | The All items tab in Work. | / · V | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Pipelines | What runs on GitHub and in Azure DevOps, whoever started it: the jobs, the log of each step, and why it failed. | The Pipelines tab in Work. | ↵ · W · S fixes · O opens it there | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Act on a pipeline | Re-run failed jobs or stages, cancel a running pipeline, or start a manual run on any branch with inputs. Every action confirms on a sheet first. | Re-run failed, Cancel run, Run pipeline…, or a row's right-click menu in Pipelines. | R re-runs · X cancels · N starts | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Pipelines in the title bar | Says from every view how many pipelines failed last and how many run, with a short list that leads to them. | The button at the title bar's end, once a pipeline has run. | ⇧I · ↵ opens a run · A shows all | An Azure DevOps sign-in, or repositories you track on GitHub. |
| One repository or project | Shows one repository or project in every list, and folds the others in the sidebar when it is grouped, until you pick everywhere again. | The first button in the title bar, once your work is in more than one place. | ⇧F | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Stand-up | Claude writes what you did, what you do today and what is in the way, for you to change and copy. | Stand-up, on My work. | U · E edits · C copies | An Azure DevOps sign-in, or repositories you track on GitHub. |
| A failed build on My work | Stands on top with why it failed. Open the log, or fix it in a session. | Under the Needs you group on My work. | L opens it · O the log · S fixes it | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Untouched for over a month | Asks whether an old item is still yours: keep it, move it to the backlog (on GitHub: take you off it) or close it. | The last group on My work; open a row. | L, then Y · B · X | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Work offline | The last read stays, and what you send waits until you are back. You can change it or remove it meanwhile. | The band over the list while you are offline. | W lists what waits | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Work items in ⌘K | Find an item by a word or its number, also one that isn't yours, and open it or start a session on it. | # and a number or a word, in ⌘K. | ⌘K, then # · ⌘↵ starts | An Azure DevOps sign-in. |
| Read again from Azure DevOps | Asks for what shows now, without the wait for the next read. | Try again on a band, or the key in any tab of Work. | ⌘R | An Azure DevOps sign-in. |

## Finding things and the keyboard

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Palette | One search over cards, sessions, surfaces, decisions, pull requests, work items, commands and settings. | The search in the title bar. | ⌘K · ⇥ steps the tabs | |
| Every setting in ⌘K | Type a setting's name, and Settings opens on its row. | A setting's name, in ⌘K. | ⌘K | |
| Back and forward | Goes through the views you have been on, as in a browser. What you wrote stays, and what is gone is skipped. | The arrows in the title bar, the side buttons of your mouse, or the keys. | ⌃⌘← back · ⌃⌘→ forward | |
| Find in what you look at | Marks every match in a conversation, a diff or an item, also in what is folded, and counts them. | The key in any view. Lists with a field of their own go to that. | ⌘F · ↵ next · ⇧↵ previous | |
| History | Search the titles and words of every past session, its handoffs and its surfaces. | History in More, the menu at the foot of the sidebar. | ⌘H · Space Y | |
| Reopen a past session | Go on in the same conversation, or in a new one from a copy of it. Archive hides one from the list. | The buttons beside a session in History. | ↵ · ⌘↵ in a new one | |
| Worktrees that stayed | Lists the worktrees that archiving left behind, each with why: files not committed, or a program that runs. | Worktrees kept, over the list in History. | | A worktree that stayed. |
| Decisions | Every surface you answered, found by what you picked, the options, why or your note. | Decisions, over the list in History. | | A surface you have answered. |
| Copy as decision record | Copies a decision as Markdown, for the folder where your repository keeps its own. | Beside a decision in History. | | A surface you have answered. |
| Show a past surface again | Has Claude open a surface from an earlier session in a new one, or in the one you were in last. | Open in a new session, under a surface or a decision in History. | | A session that showed a surface. |
| Shortcuts sheet | Every key, by where it works, with a search over them all. | “shortcuts” in ⌘K, or the key outside a text field. | ? · Space ? | |
| Change any shortcut | Give a shortcut another key. It works at once, and its buttons and the shortcuts sheet show it. A key that another shortcut has is refused, and it says which one. | Settings › Keyboard. | | |
| The Space panel | Press it and wait: a panel lists the keys that can follow, for every view and the shown session. | The key outside a text field. | Space | Vim keys on. They are at first. |
| Hints | Puts a letter on everything you can click. Type it to click. | The key outside a text field. | F | Vim keys on. They are at first. |
| Command line | Run a command by a part of its name, or go to a session with “session” and its name. | The key outside a text field. | : · Space : | Vim keys on. They are at first. |
| Mode chip | Says whether your keys type or act: INSERT, NORMAL, VISUAL, SPACE, HINTS, HELP or COMMAND. | The left end of the status bar. | | Vim keys on. They are at first. |
| List keys | Go through any list without the mouse: the sidebar, History, Performance, pull requests and Work. | The keys in a list. | J K · gg G · ↵ | Vim keys on. They are at first. |
| What the status bar said | Lists the messages that went by, the newest first. | Click the words in the status bar. | Space E | |
| Change the Vim keys | Bind the leader, the hints and the command line to other keys, add a way out of text fields, or turn them all off. | Settings › Vim. | | |

## On your iPhone

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Pair a phone | Scan a code, and your iPhone reaches MoonVane on this computer over your own private network. | Settings › Phone › Answer from your phone, then Pair a phone. | | Tailscale on both. |
| An iPhone app | MoonVane as an app of its own on the iPhone, around the same page. It switches between your computers, and says what to check when it can't reach one. | Built and installed with Xcode on a Mac. | | A Mac, and Tailscale on the phone. |
| What needs you, on the phone | The cards that wait on top and your sessions after them, as they are now. | MoonVane on the phone's Home Screen. | | A paired phone. |
| Answer a card, with Undo | Allow, deny or answer from the phone. The answer waits as long as on the computer, so you can take it back. | A row that needs you, on the phone. | | A paired phone. |
| Read and write to a session | Read its latest turn and send it a message, which waits for the turn to end. | A session's row, on the phone. | | A paired phone. |
| Notifications on the phone | The phone tells you when a card waits and you aren't at the computer. It names the session, never the command. | Turn on, on the card over the phone's list. | | A paired phone. |
| Keep this computer awake | While a session works or waits for you, so your phone reaches it. | Settings › Phone › Keep this computer awake. | | Answer from your phone on. |
| Remove a phone | Ends a phone's access at once, such as when you have lost it. | Remove, beside the phone in Settings › Phone. | | A paired phone. |
| Your server on your iPhone | The server has the phone's page of its own, so you see its sessions, answer them and write to them with this computer closed. The phone also tells you when a session or the server itself needs you (low disk, signed-out Claude or a restart), and Settings in the server's view turns either off. | moonvane --remote-control pair, or Devices › Pair an iPhone in the server's view, and scan the code. | | A server of your own, and Tailscale on it and on the phone. |

## Settings and the app

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Settings | Every setting on one page, with a list that follows as you scroll, and a search over all of them. A change is saved as you make it. | Settings in More, the menu at the foot of the sidebar. | ⌘, · Space , | |
| Set up MoonVane | Signs you in to Claude, GitHub and Azure DevOps, one step at a time. It opens by itself on a new computer. | “setup” in ⌘K. | | |
| Accent, density and type | The colour of the buttons, how much fits on screen, how large the text is and which font code has. | Settings › Appearance. | | |
| Light or dark | Switch at once, or have it follow your computer. | The moon in the title bar, or Settings › Appearance. | Space T | |
| Spinner, motion and icon | How the mark moves while a session works, less motion everywhere, and the Dock icon's look. | Settings › Appearance. | | |
| How code shows in reviews | One column or two, the code's size, wrapped lines and the width of a tab, with a diff that follows each pick. | Settings › Code and diffs. | | |
| What opens at launch | New session, the last session or Needs you. MoonVane can also open when you log in. | Settings › General. | | |
| What a session starts with | The model, the effort and the permission mode, shared with Claude Code in your terminal. | Settings › Sessions. | | |
| What counts in Needs you | Whether surfaces, mentions, comments and failed builds join the queue, and how it sorts. | Settings › Needs you & alerts. | | |
| What Claude is told of your templates | Which templates a new session's prompt lists and how many, and whether Claude offers to save a surface it draws again. | Settings › Surfaces. | | |
| Alerts and quiet hours | Hear when a session finishes too, and set the hours when only the badge changes. | Settings › Needs you & alerts. | | |
| Permission rules | What Claude may run without asking, always asks for or never does, and the folders you trust. Remove any of them here. | Settings › Permissions. | | |
| Allow a group of commands | A command's first words and a * let every command that starts so run without asking, in one repository. | The field under Always allowed, in Settings › Permissions. | | |
| Projects | The folders Claude Code worked in, each with a model and a mode of its own if you want. | Settings › Projects. | | |
| Your Claude sign-in | The subscription token your sessions run on, checked with Claude Code and kept encrypted, or Claude Code's own login. | Settings › Accounts. | | |
| Your claude.ai connectors | Sessions sign in with Claude Code's own login, and the connectors you have on claude.ai come with it. | Settings › Accounts › Sessions sign in with. | | Claude Code signed in with your subscription. |
| Add MCP servers and plugins | Paste a server's address, command, claude mcp add line or JSON block, or find a plugin. See each you have, turn a plugin off or remove one. | Settings › Servers and plugins. | | |
| What Claude can read | Keep Claude from the code of your pull requests or from discussions, everywhere or for one repository. | Settings › Accounts. | | An Azure DevOps sign-in, or repositories you track on GitHub. |
| Usage meters | How much of your plan's 5-hour and weekly windows is used, and by which session. | The foot of the sidebar; click for the details. | | |
| A banner at the limit | Says when your sessions go on. You can read, review and answer meanwhile. | Shows by itself. | | |
| Performance | How much CPU and memory each session and each part of MoonVane uses, now and up to seven days back, and when MoonVane stood still. Improve MoonVane with Claude starts a session in your checkout of it with those readings. | The CPU line at the foot of the sidebar; point at it for the busiest sessions. Also in More. | H L earlier, later · [ ] slow moments · O processes · M memory · N now · I improve | |
| Stop a runaway process | Warns when a session's child process stays at high CPU or keeps growing in memory, and lets you stop it from Performance while Claude Code stays running. | The warning strip over Performance's lanes, the Stop button or right-click menu on a session's child process, or the warning on the sidebar's Performance line. | | |
| A newer build | Says when there is a newer MoonVane, what is new in it and where to download it. | Shows by itself at the foot of the sidebar. | | A MoonVane you downloaded, not one you started from its code. |
| Send feedback | Mark what is wrong on a picture of the window, and file it as an issue. | Help › Send feedback…. | ⇧⌘F · Space F | |
| Logs and diagnostics | Shows the log files, or copies versions and the end of the log for a bug report. | Settings › Advanced, or the Help menu. | | |
| Zoom and full screen | Make the whole app larger or smaller from any view. | The View menu. | ⌘+ · ⌘− | |
| A view that couldn't be shown | The rest of the window goes on. Show it again tries once more, and What went wrong has the error. | In the view's place. | | |
| Empty views | A view with nothing in it says what fills it, with the button that does. | Any view with nothing in it. | | |

## Outside the window

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Dock menu | Right-click MoonVane's icon in the Dock to start a session in a folder you used recently. | Right-click the Dock icon. | | A Mac. |
| Status ring in the menu bar | It turns into an orange tile while something waits, and its menu answers the cards. | The menu bar. Settings › Needs you & alerts turns it on and off. | | |
| Answer in a panel | A small window with the oldest card, to answer it while MoonVane is minimised. | The status ring's menu. | | |
| A notification that answers | Its buttons are the card's answers, so you can answer without opening MoonVane. | Comes when a card opens while MoonVane is out of sight. Settings › Needs you & alerts turns it on and off. | | |
| Badge, bounce and chime | The app icon counts what waits. On a Mac it can bounce, and a chime can tell you too. | Comes when a card opens while MoonVane is out of sight. Settings › Needs you & alerts has each. | | |
| The next waiting card, from any app | Brings MoonVane forward on the next card that waits, whatever app you are in. | The key in any app. Settings › Keyboard turns it on and off. | ⌥⌘J | |
| moonvane . in a terminal | Opens MoonVane on New session, with the folder your terminal is in. | moonvane and a folder, in a terminal. | | |
| Sessions go on through a restart | Quit to start a new build while sessions are busy, and they work on. Start MoonVane within 10 minutes and it has them again. | Quit MoonVane while a session works, and press Quit, they go on. | | |
| Quit once they are done | Quitting while sessions are busy asks first. MoonVane can wait for them and then quit by itself. | Quit MoonVane while a session works. | | |
