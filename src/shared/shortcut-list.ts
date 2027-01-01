// Every key the window has, by where it works: what the `?` sheet and Settings › Keyboard list, and what a conflict is
// checked against. Loads with those two, not with the window.

import type { ShortcutId } from "./default-keys.js";
import type { KeyMap } from "./key-map.js";

/** Why a key can't be changed. */
export type Fixed = "app" | "go" | "together" | "two" | "typed";

/**
 * Where a key acts, as finely as two keys can be the same without getting in each other's way. `everywhere` is all of
 * them but `after Space`. What has the focus comes before the view around it, as a sidebar row or a code block does.
 */
type Place =
  | "everywhere"
  | "everywhere but iterations"
  | "after Space"
  | "sidebar"
  | "code"
  | "home"
  | "tour"
  | "performance"
  | "steps"
  | "history"
  | "library"
  | "queue"
  | "pulls"
  | "session"
  | "subagents"
  | "mcp"
  | "handoff"
  | "open pull"
  | "plan"
  | "archive"
  | "merge"
  | "coordinator"
  | "take back"
  | "rules"
  | "landing"
  | "notes"
  | "review"
  | "cloud review"
  | "files"
  | "overview"
  | "threads"
  | "iterations"
  | "findings"
  | "own pull"
  | "answer"
  | "session answer"
  | "my work"
  | "old item"
  | "sprint"
  | "all items"
  | "pipelines"
  | "short pipelines"
  | "discussions"
  | "work item";

/** One row: a shortcut you can change, by its id, or a fixed key as the Mac writes it, with why. */
export type Row = {
  name: string;
  at: readonly Place[];
} & ({ id: ShortcutId; keys?: undefined } | { id?: undefined; keys: string; why: Fixed; holds: readonly string[] });

/** A tab of the `?` sheet and of Settings › Keyboard. */
export type Tab =
  "Everywhere" | "Needs you" | "PRs" | "Session" | "Coordinator" | "Surface" | "Review" | "Work" | "Space";

const NAMED: Record<string, string> = {
  "↵": "Enter",
  "⇥": "Tab",
  Esc: "Escape",
  "↑": "ArrowUp",
  "↓": "ArrowDown",
  "←": "ArrowLeft",
  "→": "ArrowRight",
  PgUp: "PageUp",
  PgDn: "PageDown",
  Menu: "ContextMenu",
  "−": "-",
};

/** The keys a fixed row's text names, as `keys.json` writes them. Of two keys one after the other, the first. */
function heldBy(text: string): string[] {
  if (text.startsWith("W ")) return ["W"];
  return text.split(/ \/ | /).flatMap((one) => {
    const mods = one.match(/^[⌥⇧⌘]*/)?.[0] ?? "";
    const key = one.slice(mods.length);
    const [mod, alt, shift] = [mods.includes("⌘"), mods.includes("⌥"), mods.includes("⇧")];
    const before = `${mod ? "Mod+" : ""}${alt ? "Alt+" : ""}${shift ? "Shift+" : ""}`;
    if (key === "1–9") return [..."123456789"].map((digit) => before + digit);
    const isName = key in NAMED || /^(F\d+|Home|End)$/.test(key);
    return [before + (isName ? (NAMED[key] ?? key) : key.charAt(0).toUpperCase())];
  });
}

const change = (id: ShortcutId, name: string, at: readonly Place[]): Row => ({ id, name, at });
/** `holds`: the keys it takes, where its text doesn't say them all. */
const fixed = (
  why: Fixed,
  keys: string,
  name: string,
  at: readonly Place[],
  holds: readonly string[] = why === "typed" ? [] : heldBy(keys),
): Row => ({ keys, name, at, why, holds });

const EVERYWHERE = ["everywhere"] as const;
/** Where a text is written that looks as it will be read. */
const WRITES = [
  "discussions",
  "work item",
  "review",
  "cloud review",
  "files",
  "overview",
  "threads",
  "own pull",
  "open pull",
  "handoff",
] as const;
/** Work's lists, with the panel of the picked item beside them. */
const ITEMS = ["my work", "sprint", "all items"] as const;
/** `old item`: the open row of one that nobody has touched for a month, which has keys of its own. */
const DEVOPS = [...ITEMS, "old item", "discussions", "work item"] as const;
const COORDINATOR = ["coordinator", "rules", "landing", "notes"] as const;
/** Where a key acts on the shown session: its chat, its Review tab, and the sidebar beside them. */
const SESSION = ["session", "review", "sidebar", ...COORDINATOR] as const;
/** Your own pull request stands over its session, and these go on. */
const OVER_SESSION = [...SESSION, "own pull"] as const;
const DIFFS = ["review", "cloud review", "files", "own pull"] as const;
const PULL = ["files", "overview", "threads", "iterations", "findings"] as const;
const LISTS = ["sidebar", "history", "library", "performance", "pulls", ...DEVOPS, "pipelines"] as const;
/** Where a discussion of an item can be answered. */
const ANSWERS = [...ITEMS, "discussions", "work item"] as const;
/** The box under a line in Files, where the review's motions go on. */
const MOTIONS = ["files", "answer"] as const;
/** G is ⇧G, the last row or line, and g waits for another. */
const ENDS = ["G", "Shift+G"];

const everywhere: Row[] = [
  change("window.palette", "Jump with the palette", EVERYWHERE),
  change(
    "window.find",
    "Find in what you are looking at; ↵ goes to the next match, ⇧↵ to the previous one, Esc closes",
    EVERYWHERE,
  ),
  change("window.newSession", "Start a session", EVERYWHERE),
  change("window.home", "Show home, where a session starts", EVERYWHERE),
  change("home.folder", "Pick or choose a folder, on home", ["home"]),
  change("home.resume", "Resume a CLI session, on home", ["home"]),
  change("home.worktree", "Pick New worktree on home, or take it off", ["home"]),
  change("window.sessionHere", "Start a session in the shown session's folder", EVERYWHERE),
  change("window.needsYou", "Show Needs you", EVERYWHERE),
  change("window.pulls", "Show pull requests", EVERYWHERE),
  change("window.devops", "Show your work", EVERYWHERE),
  change("window.nextCard", "Go to the next card that waits", EVERYWHERE),
  change("window.nextCardAnywhere", "Go to the next card that waits, from any app", EVERYWHERE),
  change("window.history", "Show History", EVERYWHERE),
  change("window.place", "Show one repository or project in the lists, or all of them", [
    "my work",
    "discussions",
    "all items",
    "pipelines",
    "pulls",
    "queue",
    "history",
  ]),
  change("window.pipelines", "Show how the pipelines do, under the title bar", EVERYWHERE),
  fixed("go", "⌘↵", "Continue a past session or handoff, in History", ["history"]),
  change(
    "window.library",
    "Show the Library, where your surface templates are; from the session that makes a template, that draft's view there",
    EVERYWHERE,
  ),
  change("library.view", "Show the templates as a list or as pictures, in the Library", ["library"]),
  change("library.find", "Go to the search field, in the Library", ["library"]),
  change("library.edit", "Change the picked template, in the Library", ["library"]),
  change("library.rename", "Rename the picked template, in the Library", ["library"]),
  change("library.delete", "Move the picked template or draft to the trash, in the Library", ["library"]),
  change(
    "library.save",
    "Name and save the picked draft, or the template you are making or changing, in the Library or in its session",
    ["library", "session"],
  ),
  fixed("go", "↵", "Use the picked template in a new session, or open the picked draft as a view, in the Library", [
    "library",
  ]),
  fixed(
    "go",
    "⌘↵",
    "Use the picked template in the last session, or open the picked draft as a session, in the Library; ask Claude while you make one",
    ["library"],
  ),
  fixed(
    "together",
    "H / L",
    "Go to the picture before or after, or from the list into the template's panel and back, in the Library; ← and → too",
    ["library"],
    [...["H", "L", "ArrowLeft", "ArrowRight"]],
  ),
  fixed("together", "⌘1–9", "Show workspace 1 to 9", EVERYWHERE),
  change("window.sessionBelow", "Show the session below, in the sidebar", EVERYWHERE),
  change("window.sessionAbove", "Show the session above, in the sidebar", EVERYWHERE),
  fixed("go", "⌃⌘← / ⌃⌘→", "Go back to where you were, or forward again; the mouse's side buttons too", EVERYWHERE, [
    ...["Mod+Ctrl+ArrowLeft", "Mod+Ctrl+ArrowRight", "Alt+ArrowLeft", "Alt+ArrowRight"],
  ]),
  change("window.sidebar", "Fold the sidebar to a rail of icons, or unfold it", EVERYWHERE),
  // Zooming in takes = too, which is + without ⇧ on a US keyboard.
  fixed("together", "⌘+ / ⌘−", "Zoom the whole app in or out", EVERYWHERE, ["Mod++", "Mod+=", "Mod+-"]),
  change("window.settings", "Open Settings", EVERYWHERE),
  change("window.tour", "Open the Tour", EVERYWHERE),
  fixed("app", "← / →", "Go to a demonstration's step before or the next one, in the Tour", ["tour"]),
  fixed("go", "↵", "Play a demonstration again, in the Tour", ["tour"]),
  change("tour.open", "Open the place where the feature is, in the Tour", ["tour"]),
  fixed(
    "together",
    "H / L",
    "Go to a time before or after, in Performance; ← and → too",
    ["performance"],
    [...["H", "L", "ArrowLeft", "ArrowRight"]],
  ),
  fixed("together", "[ / ]", "Go to the slow moment before or after, in Performance", ["performance"]),
  change("performance.now", "Go back to now, in Performance", ["performance"]),
  change("performance.memory", "Show memory or CPU over time, in Performance", ["performance"]),
  change("performance.open", "Open a row to its processes, in Performance", ["performance"]),
  change("performance.improve", "Improve MoonVane with Claude, in Performance", ["performance"]),
  change("window.feedback", "Send feedback", EVERYWHERE),
  change("window.shortcuts", "Show keyboard shortcuts", EVERYWHERE),
  fixed(
    "app",
    "⇥ / ⇧⇥",
    "Step through the tabs or filters: the palette, the shortcuts sheet, Needs you, History, the Library, Performance, Work, the pull requests, a pull request's review and your server in Settings",
    EVERYWHERE,
  ),
  fixed("app", "⇧F10 / Menu", "Open the right-click menu for the focused row", EVERYWHERE),
  fixed("app", "Esc", "Leave the text field", EVERYWHERE),
  change("write.markdown", "Show the text you write as markdown, or as it will look", WRITES),
  fixed("typed", "⌘B / ⌘I / ⌘E", "Make the selected words bold, italic or code, while you write", WRITES),
  fixed("typed", "⌘K", "Link the selected words, while you write", WRITES),
  fixed("typed", "/", "Add a table, a list, code or another block, while you write", WRITES),
  fixed(
    "together",
    "J / K",
    "Move through the list: the sidebar, History, the Library, Performance, pull requests, Work, a turn's steps",
    [...LISTS, "tour", "steps"],
  ),
  fixed(
    "two",
    "gg / G",
    "Go to the list's first or last row",
    [...LISTS, "overview", "threads", "iterations", "own pull", "steps"],
    ENDS,
  ),
  fixed(
    "together",
    "L / H",
    "Step into a workspace's sessions in the sidebar, History's preview or Needs you's open card, or back out",
    ["sidebar", "history", "queue"],
  ),
  fixed("together", "← / →", "Fold the sessions under a row in the sidebar, or show them", ["sidebar"]),
  fixed("together", "V / S / T", "Place the sidebar's session beside, below or as a tab of the shown one", ["sidebar"]),
  fixed("together", "⌥↑ / ⌥↓", "Move the workspace up or down, on its row in the sidebar", ["sidebar"]),
  change("sidebar.diff", "Show the diff since you looked, on a sidebar row that counts one", ["sidebar"]),
  change("code.wrap", "Wrap the code block the focus is in", ["code"]),
  fixed("go", "↵", "Open the code block the focus is in, large", ["code"]),
  change("leader", "Show the keys that can follow, at the view's foot", EVERYWHERE),
  change("hints", "Label what you can click; type a label to click it", ["everywhere but iterations"]),
  change("command", "Open the command line at the status bar", EVERYWHERE),
];

const needsYou: Row[] = [
  fixed(
    "go",
    "⌘↵",
    "Answer the open card: allow, trust and load, send, start a coordinator's sessions, or fix a failed build in a session",
    ["queue"],
  ),
  fixed("go", "↵", "Deny, from the note", ["queue"]),
  fixed(
    "together",
    "J / K",
    "Open the next or previous card or earlier ask, or move through the quiet rows when none is open",
    ["queue"],
  ),
  change("queue.skip", "Skip to the next card", ["queue"]),
  change("queue.log", "Open the log of the open failed build", ["queue"]),
  change("briefs.edit", "Edit the briefs a coordinator proposes, or show all of a long change", ["queue"]),
  change("briefs.picture", "Go to the next picture a coordinator's proposal passes on", ["queue"]),
  fixed("go", "↵", "Leave out the picture you are on, in a coordinator's proposal", ["queue"]),
  fixed("together", "1–9", "Pick a question's option", ["queue"]),
  change("question.recommended", "Pick the recommended option", ["queue"]),
  change("question.mix", "Mix two or more options on a question", ["queue"]),
  change("queue.undo", "Undo the last answer while it waits to send", ["queue"]),
  change("queue.notNow", "Not now, to a mention", ["queue"]),
  change("queue.filters", "Go to the filters", ["queue"]),
  change("window.help", "Show help on each part of the view", [
    "queue",
    "session",
    "history",
    "performance",
    ...DEVOPS,
    "pipelines",
    "pulls",
    ...PULL,
    "own pull",
    "review",
    "cloud review",
  ]),
];

const pulls: Row[] = [
  fixed(
    "go",
    "↵",
    "Start the review, or work through the comments on your own; after a link to one comment or file, go on to it",
    ["pulls"],
  ),
  change("pulls.whole", "Review the whole pull request, where ↵ shows only what was pushed since your review", [
    "pulls",
  ]),
  change("pulls.next", "Go to the next one to review", ["pulls"]),
  change("pulls.view", "Open View: group, sort, and what to leave out; ⌫ in it has everything back", ["pulls"]),
  change("pulls.find", "Find a pull request; ↑ and ↓ move among them, ↵ goes to one, Esc clears", ["pulls"]),
  change(
    "pulls.sync",
    "Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed",
    ["pulls"],
  ),
  change("pulls.start", "Have Claude start on what is in the way of your own: a conflict, a failed build or comments", [
    "pulls",
  ]),
  change("pulls.merge", "Merge your own that is ready, or mark your draft ready for review, once you confirm it", [
    "pulls",
  ]),
  change("pulls.seePush", "See what was pushed after the approval, when Merge asks", ["merge"]),
  fixed("together", "L / H", "Open the row or folded group, or close the row, then fold its group", ["pulls"]),
  fixed("app", "Esc", "Go back to the work item or session whose link led here", ["pulls"]),
];

const session: Row[] = [
  change("session.review", "Show the Review tab, or the session", SESSION),
  change("session.maximize", "Maximize the stage or the plan beside the chat, or restore it", [
    "session",
    "sidebar",
    ...COORDINATOR,
  ]),
  change("session.rename", "Rename the session", OVER_SESSION),
  change("session.done", "Mark the session done, or not done", [...OVER_SESSION, ...PULL]),
  change("session.subagents", "Show the subagents", SESSION),
  change("session.app", "Show the running app beside the chat, or put it away", SESSION),
  change("session.templates", "Show the Templates tab on the stage, or put it away", SESSION),
  change("session.shell", "Open the terminal under the conversation or go to it, or fold it from inside", SESSION),
  change("session.mcp", "Show the MCP servers", ["session", "review", "sidebar"]),
  change("session.handoff", "Hand off to a new session", OVER_SESSION),
  change("session.terminal", "Go on with the session in a terminal", OVER_SESSION),
  change("handoff.save", "Save the handoff, in the handoff sheet", ["handoff"]),
  fixed("go", "⌘↵", "Start the next session, in the handoff sheet", ["handoff"]),
  fixed("go", "⌥↵", "Add a phase, in the New plan sheet", ["plan"]),
  fixed("together", "⌥↑ / ⌥↓", "Move the phase, in the New plan sheet", ["plan"]),
  change("plan.save", "Save the plan, in the New plan sheet", ["plan"]),
  fixed("go", "⌘↵", "Draft the plan or start phase 1, in the New plan sheet", ["plan"]),
  change("subagents.stop", "Stop every running subagent, in the subagents pane", ["subagents"]),
  fixed("go", "⌫", "Go back to every subagent, in the subagents pane", ["subagents"]),
  fixed("go", "↵", "Go to what a subagent waits for, in the subagents pane", ["subagents"]),
  fixed("app", "Esc", "Close the subagents pane", ["subagents"]),
  change("mcp.find", "Find a tool, in an MCP server's menu", ["mcp"]),
  fixed("go", "⌫", "Go back to every MCP server, in an MCP server's menu", ["mcp"]),
  change("steps.nextFailure", "Go to the next step that failed, in a turn's steps", ["steps"]),
  change("session.archive", "Archive the session", [...OVER_SESSION, ...PULL]),
  fixed("go", "↵", "Stop the turn and archive, when Archive asks", ["archive"]),
  change("session.archiveLater", "Archive or go to a terminal once the turn ends, when asked", ["archive"]),
  fixed("app", "Esc", "Keep the session, when Archive asks", ["archive"]),
  fixed("go", "↵", "Send the message", ["session"]),
  fixed("go", "⌘↵", "Allow what the card over the message box asks, also while you write", ["session"]),
  fixed("go", "⌥↵", "Ask on the side, outside the conversation", ["session"]),
  fixed("app", "Esc", "Close what you asked on the side", ["session"]),
  fixed("app", "↑ ↓", "Step through messages you sent", ["session"]),
  change("session.message", "Focus the message box", [...SESSION, "home"]),
  change("session.note", "Write a note on the text selected in the chat", SESSION),
  fixed("go", "↵", "Attach the note to the message", ["session"]),
  fixed("go", "⌘↵", "Send the note now, by itself", ["session"]),
  change("session.stop", "Stop Claude", SESSION),
  change("session.restart", "Start a session that stopped again", ["session", "sidebar", ...COORDINATOR]),
];

const coordinator: Row[] = [
  change("briefs.edit", "Edit the briefs a coordinator proposes", ["coordinator"]),
  change("briefs.picture", "Go to the next picture a coordinator's proposal passes on", ["coordinator"]),
  fixed("go", "↵", "Leave out the picture you are on, in a coordinator's proposal", ["coordinator"]),
  fixed("go", "⌘↵", "Start the sessions a coordinator proposes", ["coordinator"]),
  fixed("go", "↵", "Reply to the session that asks, or open the one shown, under a coordinator's turn", [
    "coordinator",
  ]),
  change("coordinator.makeRule", "Make a standing rule of a session's question, under a coordinator's turn", [
    "coordinator",
  ]),
  change("coordinator.raiseShare", "Raise the share of the 5-hour window for today, under a coordinator's turn", [
    "coordinator",
  ]),
  change("coordinator.takeBack", "Take back what a coordinator decided last without you", ["coordinator"]),
  fixed("go", "↵", "Stop the session that works on it, when Take back asks", ["take back"]),
  change("coordinator.takeBackLater", "Let that session end its turn first, when Take back asks", ["take back"]),
  fixed("app", "Esc", "Don't take it back, when Take back asks", ["take back"]),
  change("coordinator.addFolder", "Add a folder a coordinator works in", COORDINATOR),
  change("rules.add", "Add a standing rule, on a coordinator's Rules", ["rules"]),
  fixed("go", "⌘↵", "Open Landing, once all of a coordinator's sessions are done", ["coordinator"]),
  fixed("go", "⌘↵", "Push a coordinator's sessions in this order, on its Landing", ["landing"]),
  fixed("together", "J / K", "Move the picked session down or up the order, on a coordinator's Landing", ["landing"]),
  change("landing.commit", "Commit what a session left uncommitted, on a coordinator's Landing", ["landing"]),
  change("notes.edit", "Edit the note you are on, on a coordinator's Notes", ["notes"]),
  change("notes.add", "Write a note, on a coordinator's Notes", ["notes"]),
];

const surface: Row[] = [
  fixed("together", "1–9", "Pick option 1–9", ["session"]),
  change("question.recommended", "Accept recommended option", ["session"]),
  fixed("go", "⌘↵", "Send surface reply", ["session"]),
  fixed("app", "Esc", "Leave comment or edit mode", ["session"]),
];

const review: Row[] = [
  fixed(
    "together",
    "J / K",
    "Next or previous change, across the files, in Review and Cloud review; in zen mode the one that shows",
    ["review", "cloud review"],
  ),
  fixed("together", "[ / ]", "Previous or next file, in Review and Cloud review", ["review", "cloud review"]),
  change(
    "review.viewed",
    "Mark the file viewed: the one the focus is in, else the next not viewed; in the file list, also all in a folder or chapter",
    DIFFS,
  ),
  fixed(
    "app",
    "↑ ↓ ← →",
    "Move in the file list: → opens a folder or goes into it, ← folds it or goes to the one it is in",
    DIFFS,
  ),
  fixed("app", "Home / End", "Go to the file list's first or last row", DIFFS),
  fixed("go", "↵", "Go to the file in the diffs, or open or fold the folder or chapter, in the file list", DIFFS),
  change("review.filter", "Filter the files; ↓ goes into the list, ↵ to the first match, Esc clears", DIFFS),
  change("review.filterToo", "Filter the files too, in a session's Review, Cloud review and your own pull request", [
    "review",
    "cloud review",
    "own pull",
  ]),
  change("review.tree", "Hide or show the file tree", DIFFS),
  change("review.comment", "Comment on the code selected in the diff, on the cursor's line, or on Overview's step", [
    ...DIFFS,
    "overview",
  ]),
  change(
    "review.edit",
    "Change the code selected in the diff yourself, or the lines the cursor is in, or what Claude is told of the finding that is open",
    ["review"],
  ),
  fixed("app", "↑ ↓ ← →", "Move the cursor in the diff's code; with ⇧, select", DIFFS),
  fixed("app", "⇥ / ⇧⇥", "Take the cursor to Split's new side, or back to its old one", DIFFS),
  change("review.suggest", "Suggest a change to the new lines, in a comment box", DIFFS),
  change("review.wrap", "Wrap the file's diff lines, or unwrap them", DIFFS),
  change(
    "review.nextAnswer",
    "Go to Claude's next answer to your comments, or a review skill's next finding, in a session's Review",
    ["review"],
  ),
  change(
    "review.settle",
    "Settle the comment whose answer is open, or leave the finding that is open, and go to the next, in a session's Review",
    ["review"],
  ),
  change("review.fix", "Have Claude fix the finding that is open, and go to the next, in a session's Review", [
    "review",
  ]),
  change("review.newest", "Show the newest, once files have changed under a session's Review", ["review"]),
  change(
    "session.message",
    "Ask Claude about the code selected in the diff, or the cursor's line, in a session's Review, or in zen mode about the change, and ask more in its box; outside the code, or in an empty question, go to the chat's message box",
    ["review", "session answer"],
  ),
  change("pull.commentAnswer", "Turn Claude's answer to a question about lines into your comment on them", [
    "answer",
    "session answer",
  ]),
  fixed("go", "↵", "Have Claude fix the finding that shows alone, and go to the next, in a session's Review", [
    "review",
  ]),
  fixed("app", "Esc", "Leave zen mode, in a session's Review", ["review"]),
  fixed("go", "⌘↵", "Approve the changes, in a session's Review", ["review"]),
  fixed("go", "⇧⌘↵", "Request changes, in a session's Review", ["review"]),
];

const pull: Row[] = [
  change(
    "pull.goTo",
    "Go to a file of the review, a symbol it adds or changes (@), or a line of the open file (:)",
    PULL,
  ),
  change("pull.nextSuggestion", "Go to Claude's next suggestion", ["files"]),
  change("pull.addSuggestion", "Add the suggestion to your review", ["files", "findings"]),
  change("pull.editSuggestion", "Edit the suggestion before you add it", ["files", "findings"]),
  change("pull.discard", "Discard the suggestion; in Threads, resolve the thread", ["files", "findings", "threads"]),
  fixed("go", "↵", "Comment on the selection or the cursor's line", ["files"]),
  change(
    "pull.ask",
    "Ask Claude about the lines selected in the diff, in a box under them, or with none about the pull request, or in zen mode about the change; in that box, ask more",
    [...PULL, "answer"],
  ),
  change("pull.rail", "Hide or show the context rail", PULL),
  change("pull.reviews", "Open or close the Reviews panel: your review skills, and how each goes", [...PULL, "review"]),
  fixed("go", "⇧⌘↵", "Finish review: your drafts, your vote and Post (⌘↵ too)", PULL),
  fixed("go", "⌘↵", "Post your drafts as comments, on a pull request that is open and no longer asks you", PULL),
  fixed("app", "Esc", "Back to the pull requests; in zen mode, out of it first", PULL),
  change("pull.chapter", "Go to the open chapter in the file tree, in Files", ["files"]),
  fixed("two", "]] / [[", "Open the next or previous chapter in the file tree", MOTIONS),
  fixed("two", "]c / [c", "Next or previous change, across the files", MOTIONS),
  fixed("two", "]t / [t", "Next or previous thread", MOTIONS),
  fixed("two", "]s / [s", "Next or previous suggestion of Claude's", MOTIONS),
  fixed("two", "]f / [f", "Next or previous file", MOTIONS),
  fixed("two", "gg / G", "Top or bottom of the file the focus is in", MOTIONS, ENDS),
  fixed("two", "gd", "Peek at the definition of a name in the diff; again, of the next name on the line", MOTIONS),
  fixed("go", "↵ / ⇧↵", "In a peek, go to the definition, or list the name's uses in the pull request", ["files"]),
  fixed("two", "zc / zo", "Fold or open the change the focus is in", MOTIONS),
  change(
    "pull.zen",
    "Zen mode: read one change at a time, or a review skill's findings, with nothing around it, or go back to all of them",
    [...PULL, "review"],
  ),
  fixed("together", "[ / ]", "Step through the filters, in Threads", ["threads"]),
  fixed("go", "↵", "Open the step or the file in Files, in Overview", ["overview"]),
  fixed(
    "together",
    "J / K",
    "Move through the threads, the findings, the pushes in Iterations, the steps or files in Overview, or the changes in zen mode",
    ["files", "threads", "findings", "iterations", "overview"],
  ),
  change("pull.onlyNew", "Show only what was pushed since you looked, in Overview", ["overview"]),
  change("pull.start", "Start with the riskiest file, or go on where you left off, in Overview", ["overview"]),
  change(
    "pull.reply",
    "Reply to the thread, in Threads and in zen mode; have Claude read again, in Overview after its read failed and in Files where it missed a chapter",
    ["files", "threads", "overview"],
  ),
  fixed(
    "go",
    "↵",
    "Show the thread in Files, in Threads, or the finding, in Findings; open the pushes in Files, in Iterations",
    ["threads", "findings", "iterations"],
  ),
  fixed("together", "F / T", "Pick the pushes to compare from and to, in Iterations", ["iterations"]),
  change("pull.everyChange", "Show every change again, in Iterations", ["iterations", "own pull"]),
  fixed("go", "⌘↵", "Start with Claude, on your own pull request without a session", ["own pull"]),
  change("ownPull.askAgain", "Set Waiting for Reviewer, or take it off, on your own pull request", ["own pull"]),
  fixed("together", "N / J / K", "Move to the next or previous open thread, on your own pull request", ["own pull"]),
  fixed("together", "J / K", "Move to the next or previous check, on your own pull request", ["own pull"]),
  change("ownPull.reply", "Reply to the picked thread, on your own pull request", ["own pull"]),
  fixed("go", "↵", "Act on the picked thread, on your own pull request", ["own pull"]),
  fixed("go", "↵", "Fix the picked check's build in a session, on your own pull request", ["own pull"]),
];

const devops: Row[] = [
  fixed("go", "↵", "Open the work item", DEVOPS),
  change(
    "devops.start",
    "Start a session from the work item, fix its failed build or run, or go to the session that is open",
    [...DEVOPS, "pipelines"],
  ),
  change("devops.reply", "Write in the discussion, on a work item's page and in Threads", ANSWERS),
  fixed("typed", "@", "Name someone, in a comment on a work item", DEVOPS),
  fixed("typed", "#", "Link a work item, in a comment on one", DEVOPS),
  fixed("typed", "!", "Link a pull request, in a comment on a work item", DEVOPS),
  change("devops.move", "Move the work item to another state or sprint, from its page or the board", [
    ...ITEMS,
    "old item",
    "work item",
  ]),
  change("devops.people", "Change who has an issue on GitHub, on its page", ["work item"]),
  change("devops.milestone", "Change the milestone of an issue on GitHub, on its page", ["work item"]),
  change("devops.draft", "Have Claude draft a reply, in Threads", [...ITEMS, "discussions"]),
  change("devops.earlier", "Show or hide the earlier messages of a long discussion, in Threads", ["discussions"]),
  change("devops.editDraft", "Edit Claude's draft, on a work item's page and in Threads", ANSWERS),
  change("devops.edit", "Edit the text of the work item, on its page", ["work item"]),
  fixed(
    "app",
    "→ / ←",
    "Open the next part of a long description on a work item's page, or fold the last one; with ⇧, all of them",
    ["work item"],
  ),
  fixed("app", "⇥ / ⇧⇥", "Step between My work, Sprint, Threads, All items and Pipelines", [...DEVOPS, "pipelines"]),
  change("devops.nextDiscussion", "Go to the next discussion that waits for you, in Threads", ["discussions"]),
  change(
    "devops.notNow",
    "Say Not now to the discussion that waits for you, or take that back, in Threads and on a work item's page",
    ANSWERS,
  ),
  fixed("app", "PgUp / PgDn", "Scroll the picked discussion, in Threads", ["discussions"]),
  fixed("app", "Esc", "Leave the work item for what it was opened from", ["work item"]),
  change("devops.criteria", "Have Claude check a work item's acceptance criteria against its pull request", [
    "work item",
  ]),
  change("devops.details", "Show or hide a work item's details, in a narrow window", ["work item"]),
  change("devops.history", "Show or hide a work item's history, on its page", ["work item"]),
  change("devops.standUp", "Write your stand-up, in My work", ["my work", "old item"]),
  fixed("go", "↵", "Open the run, in Pipelines", ["pipelines"]),
  fixed("app", "Esc", "Leave the run for the list, in Pipelines", ["pipelines"]),
  change("pipelines.all", "Show all of them in Work, from the pipelines under the title bar", ["short pipelines"]),
  change("devops.why", "Have Claude say why the picked run failed, in Pipelines", ["pipelines"]),
  change("pipelines.rerun", "Re-run the failed jobs or stages of the picked run, in Pipelines", ["pipelines"]),
  change("pipelines.cancel", "Cancel the running pipeline, in Pipelines", ["pipelines"]),
  change("pipelines.run", "Start a manual pipeline run, in Pipelines", ["pipelines"]),
  change(
    "devops.log",
    "Open the log of the failed build, in My work and on a work item's page, or the run where it ran, in Pipelines",
    ["pipelines", "my work", "work item"],
  ),
  fixed("together", "L / H", "Open a row in place, or close it, in My work", ["my work", "old item"]),
  change("devops.keep", "Keep the open item that nobody has touched for over a month, in My work", ["old item"]),
  fixed(
    "together",
    "B / X",
    "Move that item to the backlog, or take you off an issue, or close either, on a sheet you send",
    ["old item"],
  ),
  change("devops.outbox", "Open the waiting changes sheet (Outbox), when changes wait to go out", DEVOPS),
  change(
    "devops.tasks",
    "Have Claude suggest the tasks of an item that has none, in Sprint, or the sub-issues of an issue, on its page",
    ["sprint", "work item"],
  ),
  change("devops.board", "Show the sprint as a board, or as a list, in Sprint", ["sprint"]),
  fixed("together", "H / L", "Go to the column on the left or right, on the board", ["sprint"]),
  fixed("together", "[ / ]", "Go to the sprint before or after, in Sprint", ["sprint"]),
  fixed("app", "⌘Z", "Send the card you just dropped in another column back, on the board", ["sprint"]),
  change("devops.sprintView", "Group the sprint and pick what it shows, in Sprint", ["sprint"]),
  change("devops.find", "Go to the find field, in All items or from a sprint without items", ["all items", "sprint"]),
  change("devops.itemsView", "Pick the order and whether done items show, in All items", ["all items"]),
  change(
    "devops.refresh",
    "Read your work, the sprint, your discussions, all items, the pipelines or the open work item again",
    [...DEVOPS, "pipelines"],
  ),
];

const NEXT = ["after Space"] as const;
const space: Row[] = [
  change("space.needsYou", "Needs you", NEXT),
  change("space.nextCard", "Next card that waits", NEXT),
  change("space.pulls", "Pull requests", NEXT),
  change("space.devops", "Work", NEXT),
  change("space.history", "History", NEXT),
  change("space.home", "Home", NEXT),
  fixed("together", "1–9", "Workspace 1 to 9", NEXT),
  change("space.newSession", "Start a session", NEXT),
  change("space.review", "Review or the session", NEXT),
  change("space.subagents", "Subagents", NEXT),
  change("space.app", "The running app", NEXT),
  change("space.shell", "The terminal", NEXT),
  change("space.message", "Message box", NEXT),
  change("space.paneLeft", "Focus the pane on the left", NEXT),
  change("space.paneRight", "Focus the pane on the right", NEXT),
  fixed("two", "W", "Pane keys", NEXT),
  change("space.zen", "Zen mode", NEXT),
  change("space.sidebar", "Fold or unfold the sidebar", NEXT),
  change("space.theme", "Light or dark", NEXT),
  change("space.settings", "Settings", NEXT),
  change("space.command", "Command line", NEXT),
  change("space.earlier", "Earlier messages", NEXT),
  change("space.feedback", "Send feedback", NEXT),
  change("space.shortcuts", "Every key", NEXT),
  fixed("two", "W H / J / K / L", "Focus the pane that way", NEXT),
  fixed("two", "W ⇧H / ⇧J / ⇧K / ⇧L", "Move the session to that side of the layout", NEXT),
  fixed("two", "W M H / J / K / L", "Move the session into the pane that way, as a tab", NEXT),
  fixed("two", "W V / S", "Split the pane's tab out to the right, or below", NEXT),
  fixed("two", "W X", "Move the session to a row of its own", NEXT),
  fixed("two", "W =", "Even out the pane sizes", NEXT),
  fixed("two", "W Z", "Maximize the pane, or restore it", NEXT),
  fixed("two", "W F", "Maximize the stage or the plan beside the chat, or restore it", NEXT),
];

/** The tabs in their order, each with its rows; `sub` heads the rows from `from` on. */
export const TABS: readonly { title: Tab; rows: readonly Row[]; sub?: { title: string; from: number } }[] = [
  { title: "Everywhere", rows: everywhere },
  { title: "Needs you", rows: needsYou },
  { title: "PRs", rows: pulls },
  { title: "Session", rows: session },
  { title: "Coordinator", rows: coordinator },
  { title: "Surface", rows: surface },
  { title: "Review", rows: [...review, ...pull], sub: { title: "PR only", from: review.length } },
  { title: "Work", rows: devops },
  { title: "Space", rows: space },
];

/** Whether two places are ever the same one. Space's next key is its alone. */
function meet(a: Place, b: Place): boolean {
  if (a === b) return true;
  if (a === "after Space" || b === "after Space") return false;
  // In Iterations F picks a push, before it is a hint key.
  if (a === "everywhere but iterations") return b !== "iterations";
  if (b === "everywhere but iterations") return a !== "iterations";
  return a === "everywhere" || b === "everywhere";
}

/** The row that has a key, by its name and its tab. */
export type Holder = { tab: Tab; name: string };

/** The tab and the row that has `key` where `id` works, with the keys as bound; null when it is free there. */
export function holderOf(id: ShortcutId, key: string, keys: KeyMap): Holder | null {
  const at = TABS.flatMap((t) => t.rows.filter((r) => r.id === id).flatMap((r) => r.at));
  for (const { title, rows } of TABS) {
    const row = rows.find(
      (r) =>
        r.id !== id &&
        (r.id ? keys[r.id] === key : r.holds.includes(key)) &&
        r.at.some((one) => at.some((other) => meet(one, other))),
    );
    if (row) return { tab: title, name: row.name };
  }
  return null;
}
