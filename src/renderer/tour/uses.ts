// How the Tour notices that you used a feature (plan TR15), by the feature's id: the keys that do it and the controls you
// press for it. Apart from the features, so noticing loads none of their texts. A feature's commands and settings aren't
// here: those are its claims. Main notices ⌥⌘J, which the system gives to it alone. `tests/renderer/tour/uses.test.ts` names every feature that nothing here can notice.

/**
 * One way to use a feature. `press`: keys as a demonstration writes them, one after another, that the app acted on.
 * `click`: a control with this name, also with a count after it; one that starts with it when it ends with "…"; any
 * control when it is empty. `drop` and `rightClick`: the mouse on something. `alone`: not while you write in a field,
 * whose own key it is there. `in`: only while this is in sight for a key, only on something in this for the mouse. `at`: the focus is
 * in this. `typed`: the field that has the focus starts with it. `menu`: the application menu takes the key. `opens`:
 * not a single click, which only picks a row there; ↵ and a double-click open it.
 */
export type Use =
  | { press: string; in?: string; at?: string; typed?: string; menu?: true; alone?: true }
  | { click: string; in?: string; opens?: true }
  | { drop: string }
  | { rightClick: true };

const press = (keys: string, where: Omit<Extract<Use, { press: string }>, "press"> = {}): Use[] =>
  keys.split(" · ").map((one) => ({ press: one, ...where }));
const click = (names: string, where?: string): Use[] =>
  names.split(" · ").map((one) => ({ click: one, ...(where !== undefined && { in: where }) }));
const drop = (where: string): Use => ({ drop: where });
/** Any control in `where`. */
const inside = (where: string): Use => ({ click: "", in: where });

/** A row in `where`, once it is opened. */
const opened = (where: string): Use => ({ click: "", in: where, opens: true });

const SIDEBAR = ".kd-sidebar";
/** The menu at the sidebar's foot. */
const MORE = '.kd-ctx[aria-label="More"]';
const HOME = ".kd-home";
const SESSION = ".kd-session-view";
const COMPOSER = ".kd-composer";
const STAGE = ".kd-session-stage-pane";
const CHAT = ".kd-chat";
const NEEDS = ".kd-needs";
/** The open entry of a kind, with the bar of its buttons. */
const needs = (kind: string) => `.kd-needs-read[data-kind="${kind}"]`;
/** Review of a session, not of a pull request or a cloud session's branch. */
const REVIEW = '.kd-review:not(.kd-pull-review, .kd-yours, [aria-label="Review the branch"])';
const COORDINATOR = '.kd-works-in[aria-label="Works in"]';
/** What a coordinator asks over its message box, but for its proposals. */
const ITS_QUESTION = `.kd-window-session:has(${COORDINATOR}) .kd-band:not(:has(.kd-proposal-actions))`;
const CLOUD = '.kd-window-session:has([aria-label="Runs on"])';
const PULLS = ".kd-pulls";
/** The dialogs that ask before a merge and before a draft is marked ready, which the same key opens. */
const MERGE = '.kd-merge:not([aria-label^="Mark"])';
const READY = '.kd-merge[aria-label^="Mark"]';
const PULL = ".kd-pull-review";
/** A review whose pull request is no longer in the inbox. */
const LEFT = ".kd-pull-missing";
const YOURS = ".kd-yours";
const WORK = ".kd-work, .kd-item";
const SPRINT = ".kd-sprint";
const ITEM = ".kd-item";
/** A text edited as it looks, or as markdown. */
const WRITING = ".kd-prose-ways";
const THREADS = ".kd-work .kd-thread-row";
/** A pipeline's run, beside its list or on its own page. */
const RUNS = ".kd-run";
const SEARCH = ".kd-search";
const HISTORY = ".kd-history";
/** The views with help on each part. */
const HELPS = `${NEEDS}, ${WORK}, ${HISTORY}, .kd-performance, ${PULLS}, .kd-review, .kd-session-view`;
const PANES = ".kd-workspace-panes";
const PALETTE = ".kd-palette";

export const USES: Record<string, readonly Use[]> = {
  "new-session": [
    ...press("{window.newSession} · {window.home} · {leader} {space.newSession}"),
    ...click("New session", SIDEBAR),
  ],
  "pick-a-folder": [...press("{home.folder}", { in: HOME }), inside('.kd-home-folders[aria-label="Folder"]')],
  "more-folders": [
    inside(".kd-folder-box"),
    inside('.kd-home-folders[aria-label="Works in"]'),
    ...press("Space", { at: '.kd-home-folders[aria-label="Folder"]' }),
  ],
  "start-on-a-schedule": [
    ...press("↵", { at: COMPOSER, in: ".kd-home:has(.kd-when[data-on])" }),
    ...click("Schedule", HOME),
    inside(".kd-scheduled"),
  ],
  "resume-a-cli-session": [...press("{home.resume}", { in: HOME }), ...click("Resume a CLI session")],
  "start-in-the-same-folder": [...press("{window.sessionHere}"), ...click("New session in this folder")],
  "new-worktree": [...press("{home.worktree}", { in: HOME }), ...click("New worktree")],
  "always-a-new-worktree": [...click("Always start in a new worktree")],
  "worktree-from-default": [
    ...click("Start in a new worktree"),
    ...click("Switch folder to branch", HISTORY),
    inside('.kd-home-folders[aria-label="Branch base"]'),
  ],
  "start-from-a-work-item": [
    ...press("{devops.start}", { in: WORK }),
    ...click("Start a session", WORK),
    ...press("⌘↵", { at: PALETTE, typed: "#" }),
  ],
  "fix-a-failed-build": [
    ...click("Fix in a session", NEEDS),
    ...click("Fix in a session", WORK),
    ...press("⌘↵", { in: `${NEEDS} .kd-build-log` }),
  ],
  "continue-the-last-session": [...click("Continue…", HOME)],
  "review-before-you-start": [...click("Review…", HOME)],
  starters: [inside(".kd-starters")],
  "start-from-a-template": [inside(".kd-template-tiles")],
  "drop-a-folder": [drop(".kd-folder-drop[data-folder-over], .kd-sidebar-empty")],
  "trust-a-folder": [...click("Trust and load"), ...press("⌘↵", { in: ".kd-trust-list" })],
  "setup-checks": [inside(".kd-setup")],
  "pick-a-provider": [
    ...click("Gemini…", '.kd-home-folders[aria-label="Model"]'),
    ...click("Antigravity", ".kd-settings"),
  ],
  receipt: [inside(".kd-steps-toggle, .kd-receipt:not(.kd-noted)")],
  checklist: [inside(".kd-noted")],
  "message-box": [
    ...press("{session.message}", { in: SESSION }),
    ...press("{leader} {space.message}", { in: COMPOSER }),
    ...press("↵", { at: COMPOSER, in: SESSION }),
    ...click("Send", COMPOSER),
  ],
  "slash-commands": [
    inside(`${COMPOSER} [aria-label="Slash commands"]`),
    ...press("⇥ · ↵", { at: COMPOSER, typed: "/" }),
    ...press("⇥ · ↵", { at: COMPOSER, in: '[aria-label="Slash commands"]' }),
  ],
  "name-a-file": [
    inside(`${COMPOSER} [aria-label="Files"]`),
    ...press("⇥ · ↵", { at: COMPOSER, in: '[aria-label="Files"]' }),
  ],
  "shell-command": [...press("↵", { at: COMPOSER, typed: "!" })],
  "attach-files": [...click("Attach files"), drop(COMPOSER)],
  "draw-on-an-image": [...press("⌘↵ · ⌘Z", { in: ".kd-image-draw" }), inside(".kd-image-draw, .kd-image-draw *")],
  "queue-a-message": [inside(".kd-queued")],
  "open-pr-from-a-session": [...click("Open PR · Go to PR", ".kd-plan-strip")],
  "stop-claude": [...press("{session.stop}", { in: SESSION }), ...click("Stop", CHAT)],
  rewind: [...click("Rewind to here")],
  "remove-a-turn": [
    ...click("Remove this turn", ".kd-ctx"),
    ...click("Put back", CHAT),
    ...click("Remove", ".kd-remove-ask"),
  ],
  "note-on-text": [...press("{session.note}", { in: SESSION }), inside(".kd-noting, .kd-noting-over")],
  "folded-turns": [inside(".kd-fold:not([data-compact], [data-removed])"), ...click("Jump to latest")],
  "waiting-band": [
    inside(".kd-band"),
    ...press("⌘↵", { in: ".kd-band", alone: true }),
    ...press("⌘↵", { in: ".kd-column[data-waiting] .kd-composer", alone: true }),
  ],
  "always-allow": click("Always"),
  "allow-a-group": click("Add · Save", ".kd-settings-rows"),
  "model-effort-mode": [inside(".kd-session-menu-choices, .kd-session-menu-older")],
  "compact-context": [...click("Compact context")],
  "compacted-row": [inside(".kd-fold[data-compact]")],
  "go-on-in-a-new-build": click("Quit, they go on · Quit, it goes on"),
  "quit-while-busy": click("Quit now · Quit when…"),
  "rename-done-archive": [
    ...press("{session.rename} · {session.done} · {session.archive}", { in: SESSION }),
    ...click("Rename · Mark done · Mark as done · Archive"),
  ],
  "back-to-cli": [...press("{session.terminal}", { in: SESSION }), ...click("Back to CLI")],
  "context-meter": [...click("Model, effort and mode"), inside(".kd-context, .kd-context-pop")],
  subagents: [
    ...press("{session.subagents}", { in: SESSION }),
    ...press("{leader} {space.subagents}", { in: SESSION }),
    inside(".kd-asked, .kd-agents"),
  ],
  "running-app": [
    ...press("{session.app} · {leader} {space.app}", { in: SESSION }),
    ...click("App", ".kd-stage-strip"),
    inside(".kd-app"),
  ],
  "other-app": click("Allow · Always", '[aria-label^="Let Claude use"]'),
  "share-an-apps-picture": click("Share its picture"),
  aside: [...press("⌥↵", { at: COMPOSER }), ...click("Ask on the side"), inside(".kd-aside-card, .kd-aside-pane")],
  terminal: [...press("{session.shell} · {leader} {space.shell}", { in: SESSION }), inside(".kd-terminals")],
  "mcp-servers": [...press("{session.mcp}", { in: SESSION }), ...click("MCP"), inside(".kd-mcp")],
  "a-turn-that-broke": [...press("{session.restart}", { in: ".kd-turn-state" }), ...click("Start again", CHAT)],
  "images-claude-names": [inside(".kd-image")],
  "code-blocks": [...press("{code.wrap} · ↵", { at: ".kd-code-block" }), inside(".kd-code-head")],
  surfaces: [inside(".kd-stage-strip, .kd-inline-surfaces")],
  "pick-an-option": [
    ...press("1–9 · {question.recommended} · ⌘↵", { in: ".kd-surf-options" }),
    inside(".kd-surf-option-pick, .kd-surf-accept"),
  ],
  "mix-and-score": [inside(".kd-surf-mix-bar, .kd-surf-mix-pick, .kd-surf-matrix, .kd-surf-score")],
  "open-questions": [inside(".kd-surf-questions")],
  "comment-on-a-surface": [...click("Comment", ".kd-surf-top, .kd-surf-header")],
  "tables-charts-code": [inside(".kd-surf-table-wrap, .kd-surf-chart, .kd-surf-code")],
  drawings: [inside(".kd-surf-drawing, .kd-surf-frame, .kd-surf-flow")],
  "live-feeds": [...click("Refresh", STAGE)],
  "earlier-version": [inside(".kd-surf-rev-switch")],
  "pin-a-surface": [...click("Pin · Unpin", STAGE)],
  "show-or-hide-the-stage": [...click("Hide stage · Show stage")],
  "save-as-template": [...press("↵", { at: ".kd-save-template" }), ...click("Save · Update", ".kd-save-template")],
  library: [
    ...press("{window.library}"),
    ...click("Library", SIDEBAR),
    ...click("Whole Library · Open the Library"),
    inside(".kd-home-templates-head"),
  ],
  "make-a-template": [...press("⌘↵", { at: ".kd-make" }), ...click("Ask", ".kd-make"), inside(".kd-make-start-list")],
  "change-a-template": [
    ...press("{library.edit}", { at: ".kd-library-main:not([data-drafts]) [data-view-focus]" }),
    ...click("Edit", ".kd-library-acts"),
  ],
  "use-a-template": [
    ...press("↵", { at: ".kd-templates" }),
    ...press("↵ · ⌘↵", { at: ".kd-library-main:not([data-drafts]) [data-view-focus]" }),
    ...click("Use here · Use in a new session · Use in “…"),
  ],
  "copy-the-reply": [...click("Copy DSL")],
  "maximize-the-stage": [
    ...press("{session.maximize}", { in: SESSION }),
    ...press("{leader} W F", { in: STAGE }),
    ...click("Maximize · Restore", STAGE),
  ],
  "the-queue": [
    ...press("{window.needsYou} · {leader} {space.needsYou}"),
    ...click("Needs you", SIDEBAR),
    inside(".kd-titlebar-waiting"),
  ],
  "filter-what-waits": [...press("⇥ · {queue.filters}", { in: NEEDS }), inside(".kd-needs-chips")],
  "help-on-each-part": [...press("{window.help}", { in: HELPS }), ...click("help", `${HELPS}, .kd-window-footer`)],
  "answer-with-keys": [...press("J · K · 1–9 · {question.recommended} · ⌘↵ · {queue.skip}", { in: NEEDS })],
  "mix-answers": [...press("{question.mix}", { in: NEEDS }), ...click("Mix answers", ".kd-question")],
  "what-an-entry-is-about": [inside(".kd-needs-about")],
  "undo-an-answer": [
    ...press("{queue.undo}", { in: NEEDS }),
    ...click("Undo", NEEDS),
    ...click("Undo", ".kd-band-held"),
  ],
  "next-card": [...press("{window.nextCard} · {leader} {space.nextCard}")],
  "asked-in-the-chat": ["asked", "stuck"].flatMap((kind) => [
    ...press("↵", { in: needs(kind) }),
    ...click("Answer", needs(kind)),
  ]),
  mentions: [
    ...press("{queue.notNow} · ↵", { in: needs("mention") }),
    ...click("Open the item · Open the pull request · Not now", needs("mention")),
  ],
  "failed-builds": [
    ...press("{queue.log} · ⌘↵", { in: `${NEEDS} .kd-build-log` }),
    ...click("Open the log · Fix in a session", NEEDS),
  ],
  "a-push-to-your-review": [...press("↵", { in: needs("push") }), ...click("Open the review", needs("push"))],
  "comments-on-your-pull-requests": [
    ...press("↵", { in: needs("comments") }),
    ...click("Open the pull request", needs("comments")),
  ],
  "a-cloud-session-asks": [...press("↵", { in: needs("cloud") }), ...click("Cloud", ".kd-needs-chips")],
  "a-coordinators-proposal": [...press("{briefs.edit}", { in: NEEDS }), inside(`${NEEDS} .kd-proposal-actions`)],
  "decided-without-you": [
    ...press("↵", { in: `${NEEDS}:not(:has(.kd-needs-open)) [aria-label="Quiet, not counted"]` }),
    inside('[aria-label="Quiet, not counted"]'),
  ],
  "hand-off-or-compact": [
    ...click("Compact & continue · Write handoff", NEEDS),
    ...click("Compact & continue · Write handoff", CHAT),
  ],
  earlier: [inside('[aria-label="Earlier"]')],
  review: [
    ...press("{session.review}", { in: SESSION }),
    ...press("{session.review}", { in: REVIEW }),
    ...press("{leader} {space.review}", { in: SESSION }),
    ...press("{leader} {space.review}", { in: REVIEW }),
    ...click("Review", ".kd-titlebar"),
    ...click("Review this turn"),
  ],
  scopes: [inside(".kd-review-scopes:not(.kd-review-order)")],
  "diff-since-i-looked": [...press("{sidebar.diff}", { at: SIDEBAR }), ...click("Diff since I looked")],
  "file-tree": [
    ...press("{review.filterToo}", { in: REVIEW }),
    inside(`${REVIEW} [aria-label="Changed files"]`),
    ...press("↑ · ↓ · ← · → · ⇱ · ⇲", { at: `${REVIEW} [aria-label="Changed files"]` }),
  ],
  "mark-viewed": [...press("{review.viewed}", { in: REVIEW }), inside(`${REVIEW} .kd-review-viewed`)],
  "split-and-wrap": [...press("{review.wrap}", { in: REVIEW }), ...click("Unified · Split · Wrap · Unwrap", REVIEW)],
  "cursor-in-the-code": [
    ...press("↑ · ↓ · ← · → · ⇧↑ · ⇧↓ · ⇧← · ⇧→", { at: `${REVIEW} .kd-review-file`, menu: true }),
  ],
  "comment-on-code": [...press("{review.comment}", { in: REVIEW }), ...click("Comment", REVIEW)],
  "ask-about-code": [
    ...press("{session.message}", { at: `${REVIEW} .kd-review-file` }),
    ...click("Ask", REVIEW),
    ...click("Ask Claude about this line", ".kd-ctx"),
    inside(`${REVIEW} .kd-ask-under`),
  ],
  "suggest-a-change": [...press("{review.suggest}", { at: REVIEW }), ...click("Suggestion", REVIEW)],
  "show-the-newest": [...press("{review.newest}", { in: REVIEW }), ...click("Show the newest", REVIEW)],
  "revert-a-hunk": [...click("Revert · Bring back · Remove", REVIEW)],
  "change-lines-yourself": [
    ...press("{review.edit}", { at: `${REVIEW} .kd-review-file` }),
    ...click("Change this line · Change lines", ".kd-ctx"),
    inside(`${REVIEW} .kd-review-edit`),
  ],
  "open-in-editor": [...click("Open in…", REVIEW), ...click("Open in… · Copy path · Reveal…", ".kd-ctx")],
  "overview-ruler": [inside(".kd-ruler, .kd-ruler *")],
  "changed-images": [inside(".kd-image-diff")],
  "generated-files": [...click("Generated", REVIEW)],
  "review-in-zen-mode": [...press("{pull.zen}", { in: REVIEW }), ...press("{leader} {space.zen}", { in: REVIEW })],
  "approve-or-request-changes": [
    ...press("⌘↵ · ⇧⌘↵", { in: REVIEW, alone: true }),
    ...click("Approve · Request changes", REVIEW),
  ],
  "a-skill-on-the-sessions-changes": [
    ...press("{review.fix}", { in: REVIEW }),
    inside(".kd-own-reviews"),
    inside(`${REVIEW} :is([aria-label="What a review skill found"], [data-finding])`),
  ],
  "claudes-answers-to-your-review": [
    ...press("{review.nextAnswer} · {review.settle}", { in: REVIEW }),
    inside(`${REVIEW} :is([aria-label="Claude's answers"], .kd-answer)`),
  ],
  workspaces: [...press("⌘1–9 · {leader} 1–9", { in: ".kd-workspace" }), inside(".kd-workspace:not(.kd-scheduled *)")],
  "session-above-or-below": press("{window.sessionBelow} · {window.sessionAbove}"),
  panes: [drop(PANES)],
  "pane-keys": [
    ...press(
      "{leader} W H · {leader} W J · {leader} W K · {leader} W L · {leader} W ⇧H · {leader} W ⇧J · {leader} W ⇧K · {leader} W ⇧L · {leader} W V · {leader} W S · {leader} W X · {leader} W =",
      { in: PANES },
    ),
    ...press(
      "{leader} W M H · {leader} W M J · {leader} W M K · {leader} W M L · {leader} {space.paneLeft} · {leader} {space.paneRight}",
      {
        in: PANES,
      },
    ),
  ],
  "place-a-session": [...press("V · S · T", { at: SIDEBAR }), ...click("Beside… · Below… · As a tab…", ".kd-ctx")],
  "maximize-a-pane": [...press("{leader} W Z", { in: PANES }), ...click("Maximize · Restore", ".kd-workspace-tabs")],
  "fold-the-sidebar": [
    ...press("{window.sidebar} · {leader} {space.sidebar}"),
    ...click("Fold sidebar · Unfold sidebar", MORE),
  ],
  resize: [inside('[role="separator"]'), ...press("← · →", { at: '[role="separator"]' })],
  "sort-workspaces": [...click("Your order · Recent activity")],
  "fold-idle-sessions": [...click("Fold away idle for a day"), inside('.kd-headed[data-kind="idle"]')],
  "show-some-workspaces": [...click("Needs you · Working · Unsent changes", ".kd-view")],
  "group-workspaces": [...click("Nothing · Project"), inside(".kd-headed-line")],
  "clear-sessions": [...click("Clear sessions…")],
  "groups-of-your-own": [
    ...click("New group… · Take out of its group · Remove group"),
    inside('.kd-headed[data-kind="group"]'),
  ],
  "order-workspaces": [
    drop('.kd-sidebar-list:has([data-dragged="gap"])'),
    ...press("⌥↑ · ⌥↓", { at: SIDEBAR }),
    ...click("Move up · Move down", '.kd-ctx:not([aria-label="This row"])'),
  ],
  "pin-a-workspace": [...click("Pin workspace · Unpin workspace")],
  "sessions-it-started": [inside(".kd-workspace-thin")],
  "fold-its-sessions": [
    ...click("Fold its sessions · Show its sessions"),
    ...press("← · →", { at: ".kd-workspace-led" }),
  ],
  "step-into-a-workspace": [...press("L · H", { at: SIDEBAR }), inside(".kd-workspace-member")],
  "merge-forecast": [...click("Would conflict with…")],
  "lands-on": [...click("Lands on")],
  "right-click-menus": [{ rightClick: true }],
  "run-as-phases": [...click("Run as phases"), inside(".kd-run-phase"), ...press("P", { in: ".kd-home-way" })],
  "new-plan": [...press("⌘↵ · ⌥↵ · {plan.save} · ⌥↑ · ⌥↓", { in: '[aria-label="New plan"]' }), ...click("New plan")],
  "plan-strip": [inside('.kd-plan-strip[aria-label="Plan"]'), inside(".kd-plan-pane")],
  "phase-done": [inside(".kd-phase-done")],
  "hand-off": [
    ...press("{session.handoff}", { in: SESSION }),
    ...press("{handoff.save} · ⌘↵", { in: '[aria-label="Hand off"]' }),
    ...click("Hand off", SESSION),
    ...click("Hand off", ".kd-session-menu"),
  ],
  "ask-an-earlier-phase": [...click("Ask phase…"), ...click("Ask earlier session"), inside(".kd-phase-ask")],
  "start-again-from-a-handoff": [...click("Start again from this handoff")],
  "kept-worktrees": [...click("Worktrees kept", HISTORY)],
  "plans-in-history": [...click("Plans", HISTORY)],
  coordinate: [...click("Coordinate…")],
  "its-proposal": [
    ...press("{briefs.edit} · ⌘↵", { in: `${CHAT} .kd-proposal-actions, .kd-band .kd-proposal-actions` }),
    inside(".kd-proposal-actions"),
  ],
  "its-phases": [inside(".kd-brief-phase"), inside(".kd-coordinator-overview .kd-surf-row:has(.kd-plan-rings)")],
  "its-pictures": [...press("{briefs.picture}", { in: ".kd-lines-picture" }), inside(".kd-lines-picture")],
  "its-sessions": [inside(".kd-workspace-led[data-coordinator]")],
  "its-overview": [inside(".kd-coordinator-overview")],
  wakes: [inside(".kd-wake")],
  "take-back": [...press("{coordinator.takeBack}", { in: COORDINATOR }), ...click("Take back")],
  rules: [...press("{rules.add}", { in: '[aria-label="Rules"]' }), ...click("Rules", SESSION)],
  "reply-to-a-session": [
    ...press("{coordinator.makeRule}", { in: COORDINATOR }),
    ...click("Reply to #…"),
    ...click("Reply", ".kd-under-actions"),
    inside(".kd-asked-you"),
  ],
  "coordinator-notes": [
    ...press("{notes.add} · {notes.edit}", { in: '[aria-label="Notes"]' }),
    ...click("Notes", SESSION),
  ],
  landing: [...press("J · K", { in: '[aria-label="Landing"]' }), ...click("Landing", SESSION)],
  "push-in-this-order": [...press("⌘↵", { in: '[aria-label="Landing"]' }), ...click("Push", '[aria-label="Landing"]')],
  "leave-one-out": click("Send …", '[aria-label="Landing"]'),
  "several-repositories": [
    ...press("{coordinator.addFolder}", { in: COORDINATOR }),
    ...click("Add a folder", COORDINATOR),
  ],
  "its-own-questions": [...press("1–9 · ⌘↵", { in: ITS_QUESTION }), inside(ITS_QUESTION)],
  "start-it-again": [...press("{session.restart}", { in: COORDINATOR })],
  "queue-and-limits": [...press("{coordinator.raiseShare}", { in: COORDINATOR }), ...click("Raise")],
  "run-in-cloud": [...click("Run in cloud…")],
  "cloud-rows": [inside(".kd-workspace-cloud")],
  "the-open-cloud-session": [inside(".kd-workspace-cloud"), inside(CLOUD)],
  "review-a-cloud-branch": [
    ...press("{session.review}", { in: CLOUD }),
    ...click("Review", CLOUD),
    inside('[aria-label="Review the branch"]'),
  ],
  "bring-home": [...click("Bring home")],
  "open-a-pull-request": [...click("Open a pull request")],
  "pull-request-list": [
    ...press("{window.pulls} · {leader} {space.pulls}"),
    ...click("Pulls · Pull requests", SIDEBAR),
  ],
  "claudes-first-read": [inside(".kd-list-row:has(.kd-pull-read)"), inside(".kd-pull-read")],
  "pull-request-beside-the-list": [...press("L · H", { in: PULLS }), inside(`${PULLS} [data-nav-list]`)],
  "pull-request-to-its-work-item": [inside("button.kd-linked"), inside("a[data-here]"), inside(".kd-pull-linked")],
  "find-and-view-pull-requests": [
    ...press("{pulls.find} · {pulls.view}", { in: PULLS }),
    inside(".kd-pulls-find"),
    ...click("View", PULLS),
  ],
  "next-to-review": [...press("{pulls.next} · {pulls.sync}", { in: PULLS }), inside(".kd-pulls-sync")],
  "stacked-pull-requests": [inside(".kd-list-row:has(.kd-pull-elbow)")],
  "dependency-updates": [inside(".kd-list-together"), ...press("↵", { at: ".kd-list-together" })],
  "merge-your-own": [...click("Merge…", PULLS), inside(MERGE), ...press("⌘↵", { in: MERGE })],
  "mark-a-draft-ready": [...click("Mark ready…", PULLS), inside(READY), ...press("⌘↵", { in: READY })],
  "see-the-push": [...click("See the push")],
  "solve-with-claude": [
    ...press("{pulls.start}", { in: PULLS }),
    ...click("Solve with Claude · Find the cause · Draft answers"),
  ],
  "start-review": [...press("↵", { in: PULLS }), ...click("Start review")],
  walkthrough: [
    ...press("J · K · ↵ · {review.comment} · {pull.start} · {pull.onlyNew}", {
      in: `${PULL} [aria-label="Overview tab"]`,
    }),
    ...click("Overview", PULL),
  ],
  "files-by-chapter": [
    ...press("{review.viewed} · {review.filter}", { in: PULL }),
    inside(`${PULL} .kd-review-files`),
    ...press("↑ · ↓ · ← · → · ↵", { at: `${PULL} .kd-review-files` }),
  ],
  "comment-in-a-review": [
    ...press("{review.comment} · {review.suggest}", { in: `${PULL} .kd-review-diffs` }),
    ...click("Comment · Suggestion", PULL),
    ...click("Edit", `${PULL} .kd-draft-acts`),
  ],
  "review-skills": [...press("{pull.reviews}", { in: PULL }), ...click("Reviews", PULL), inside(".kd-reviews")],
  "a-reviews-findings": [
    ...click("Findings · Open the full report", PULL),
    inside(`${PULL} [aria-label="Findings tab"], ${PULL} .kd-listed`),
  ],
  "claudes-suggested-comments": [
    ...press("{pull.nextSuggestion} · {pull.addSuggestion} · {pull.editSuggestion} · {pull.discard}", {
      in: `${PULL} .kd-review-diffs`,
    }),
    inside(".kd-review-suggestion"),
  ],
  "ask-about-a-pull-request": [
    ...press("{pull.ask}", { in: PULL }),
    ...click("Ask Claude", PULL),
    inside(".kd-ask, .kd-ask-under"),
  ],
  "go-to-file-symbol-line": [...press("{pull.goTo}", { in: PULL })],
  "peek-at-a-definition": [...press("G D", { in: PULL }), inside(".kd-peek")],
  motions: [...press("] C · [ C · ] T · [ T · ] S · [ S · ] F · [ F · Z C · Z O · G G", { in: PULL })],
  chapters: [...press("{pull.chapter} · ] ] · [ [", { in: PULL }), ...click("Read this chapter")],
  "rail-and-tree": [...press("{review.tree} · {pull.rail}", { in: PULL })],
  "zen-mode": [...press("{pull.zen}", { in: PULL }), ...press("{leader} {space.zen}", { in: PULL })],
  "settle-threads": [
    ...press("J · K · {pull.reply} · {pull.discard} · [ · ] · ↵", { in: `${PULL} [aria-label="Threads tab"]` }),
    inside('[aria-label="Threads tab"]'),
  ],
  "compare-pushes": [
    ...press("F · T · ↵ · {pull.everyChange}", { in: '[aria-label="Iterations tab"]' }),
    inside('[aria-label="Iterations tab"]'),
  ],
  "review-whats-new": [...press("{pulls.whole}", { in: PULLS }), ...click("Review what's new · Whole pull request")],
  "finish-review": [...press("⇧⌘↵", { in: PULL }), ...click("Finish review")],
  "post-what-is-left": [...press("⌘↵", { in: LEFT }), ...click("Post…", LEFT)],
  "work-through-comments": [
    ...click("Work through comments"),
    ...press("J · K · {ownPull.reply} · N · ↵", { in: YOURS }),
  ],
  "start-on-your-own": [
    ...press("⌘↵", { in: YOURS }),
    ...press("⌘↵", { at: PALETTE, typed: "!" }),
    ...click("Start with Claude", YOURS),
  ],
  "checks-on-your-own": [inside(`${YOURS} [aria-label="Checks"]`)],
  "push-and-ask-again": [
    ...press("{ownPull.askAgain}", { in: YOURS }),
    ...click("Push · Set Waiting for Reviewer", YOURS),
  ],
  "link-a-pull-request-to-its-item": [inside(".kd-follow")],
  "pull-requests-in-the-palette": [...press("↵", { at: PALETTE, typed: "!" })],
  "connect-azure-devops": [...click("Sign in · Follow", ".kd-settings-page")],
  "connect-github": [...click("Use the GitHub CLI", ".kd-settings-page")],
  "my-work": [...press("{window.devops} · {leader} {space.devops}"), ...click("Work", SIDEBAR)],
  "item-beside-the-list": [inside(".kd-item-panel")],
  "work-item-page": [
    ...press("→ · ← · ⇧→ · ⇧← · {devops.details}", { in: ITEM }),
    ...press("↵", { in: WORK }),
    inside(ITEM),
  ],
  "item-history": [...press("{devops.history}", { in: ITEM }), inside(".kd-item-history")],
  "write-in-the-discussion": [...press("{devops.reply}", { in: WORK }), inside(".kd-write")],
  "name-and-link-in-a-comment": [...press("↵ · ⇥", { in: ".kd-mention" }), inside(".kd-mention")],
  "move-an-item": [...press("{devops.move}", { in: WORK }), ...click("Move", WORK)],
  "give-an-issue": [
    ...press("{devops.people} · {devops.milestone}", { in: ITEM }),
    ...click("Who has it:… · Milestone:…", ITEM),
  ],
  "edit-an-item": [...press("{devops.edit}", { in: ITEM }), ...click("Edit", ITEM)],
  "format-while-you-write": [
    ...press("{write.markdown} · ⌘I · ⌘E", { in: WRITING }),
    inside(".kd-prose-tools"),
    ...click("Markdown", ".kd-prose-ways"),
  ],
  "check-the-criteria": [...press("{devops.criteria}", { in: ITEM }), ...click("Check the criteria")],
  "start-with-claude": [...press("{devops.start}", { in: WORK }), inside(".kd-start")],
  sprint: [...press("[ · ]", { in: SPRINT }), ...click("Sprint", ".kd-work-tabs")],
  "sprint-board": [...press("{devops.board} · H · L", { in: SPRINT }), ...click("Board", SPRINT)],
  "fold-a-column": [inside(".kd-board-name"), inside(".kd-board-fold")],
  "drag-a-card": [drop('.kd-board:has([data-lit="over"])')],
  "sprint-view": [...press("{devops.sprintView}", { in: SPRINT }), ...click("View", SPRINT)],
  "suggest-tasks": [
    ...press("{devops.tasks}", { in: SPRINT }),
    ...click("Tasks", SPRINT),
    ...press("{devops.tasks}", { in: ITEM }),
    ...click("Add sub-issues", ITEM),
  ],
  threads: [
    ...press("{devops.nextDiscussion} · {devops.notNow} · ⇞ · ⇟", { in: THREADS }),
    ...click("Threads", ".kd-work-tabs"),
  ],
  "draft-a-reply": [
    ...press("{devops.draft} · {devops.editDraft}", { in: THREADS }),
    ...click("Draft with Claude", WORK),
  ],
  "a-long-discussion": [...press("{devops.earlier}", { in: THREADS }), inside(".kd-thread-earlier")],
  "all-items": [...press("{devops.find} · {devops.itemsView}", { in: SEARCH }), ...click("All items", ".kd-work-tabs")],
  pipelines: [
    ...press("↵ · {devops.why} · {devops.start} · {devops.log}", { in: RUNS }),
    ...click("Pipelines", ".kd-work-tabs"),
  ],
  "act-on-a-pipeline": [
    ...press("{pipelines.rerun} · {pipelines.cancel} · {pipelines.run}", { in: RUNS }),
    ...click("Re-run failed", RUNS),
    ...click("Cancel run", RUNS),
    ...click("Run pipeline…", RUNS),
  ],
  "pipelines-in-the-title-bar": [
    ...press("{window.pipelines}"),
    ...press("{pipelines.all} · ↵", { in: ".kd-runs" }),
    inside(".kd-runs-button, .kd-runs"),
  ],
  "one-place": [...press("{window.place}"), inside(".kd-place-switch")],
  "stand-up": [...press("{devops.standUp}", { in: WORK }), ...click("Stand-up", WORK)],
  "a-failed-build-on-my-work": [
    ...press("L · {devops.log} · {devops.start}", { in: ".kd-work-failed" }),
    inside(".kd-work-failed"),
  ],
  "untouched-for-a-month": [...press("{devops.keep} · B · X", { in: ".kd-work-old" }), inside(".kd-work-old")],
  "work-offline": [...press("{devops.outbox}", { in: ".kd-work-band" }), inside(".kd-work-band")],
  "work-items-in-the-palette": [...press("↵", { at: PALETTE, typed: "#" })],
  "read-again": [...press("{devops.refresh}", { in: WORK }), ...click("Try again", WORK)],
  palette: [...press("{window.palette}"), inside(".kd-titlebar-search")],
  "settings-in-the-palette": [
    ...click("", `${PALETTE} [id^="kd-palette-setting-"]`),
    ...press("↵", { in: `${PALETTE} [id^="kd-palette-setting-"][aria-selected="true"]` }),
  ],
  // Main notices the mouse's side buttons, which the page never hears.
  "back-and-forward": [...press("⌃⌘← · ⌃⌘→"), inside(".kd-titlebar-ways")],
  "find-in-view": [...press("{window.find}")],
  history: [...press("{window.history} · {leader} {space.history}"), ...click("History", MORE)],
  "reopen-a-session": [
    opened(".kd-history-list"),
    ...press("⌘↵", { in: HISTORY }),
    ...click("Reopen… · Continue in…", HISTORY),
  ],
  decisions: [...click("Decisions", HISTORY)],
  "copy-as-decision-record": [...click("Copy as decision record")],
  "show-a-surface-again": [...click("Open in a new session", HISTORY)],
  "shortcuts-sheet": [...press("{window.shortcuts} · {leader} {space.shortcuts}")],
  leader: [...press("{leader}")],
  hints: [...press("{hints}")],
  "change-a-shortcut": [inside(".kd-key-rows .kd-key, .kd-key-rows .kd-key-link")],
  "command-line": [...press("{command} · {leader} {space.command}")],
  "list-keys": [...press("J · K · G G · ⇧G", { at: "[data-nav-list]" })],
  "earlier-messages": [...press("{leader} {space.earlier}"), inside('[aria-label="Earlier messages"]')],
  "your-own-server": [
    ...click("Connect", '.kd-settings-page[aria-labelledby="kd-settings-server"]'),
    ...click("Run on …", ".kd-ctx"),
  ],
  "bring-home-from-your-server": [...press("2", { in: ".kd-where-menu" }), ...click("On this …", ".kd-where-menu")],
  "look-after-your-server": ["Pause", "Go on", "Show it", "Sign out…", "Delete…"].flatMap((name) =>
    click(name, '.kd-settings-page[aria-labelledby="kd-settings-server"]'),
  ),
  "limit-your-server": [
    inside('.kd-settings-page[aria-labelledby="kd-settings-server"] .kd-settings-row .kd-segmented'),
  ],
  "your-servers-view": [
    ...press("⇥", { in: ".kd-server-halves" }),
    ...["Its view", "Sign in…", "Clone", "Read them", "Update", "Open its view"].flatMap((name) =>
      click(name, '.kd-settings-page[aria-labelledby="kd-settings-server"]'),
    ),
  ],
  "pair-a-phone": [...click("Pair a phone")],
  "remove-a-phone": [...click("Remove…", '.kd-settings-page[aria-labelledby="kd-settings-phone"]')],
  settings: [
    ...press("{window.settings}", { menu: true }),
    ...press("{leader} {space.settings}"),
    ...click("Settings", MORE),
  ],
  "light-or-dark": [...press("{leader} {space.theme}"), ...click("Switch light or dark")],
  "subscription-token": [...click("Save token")],
  "claude-ai-connectors": [inside('[aria-labelledby="kd-claude-signs-in"]')],
  "add-servers-and-plugins": [inside(".kd-server-add")],
  "what-claude-can-read": [...click("Add repo · Never read · Read again")],
  "usage-meters": [inside(".kd-usage-trigger, .kd-usage")],
  "at-the-limit": [inside(".kd-limit-banner")],
  performance: [...click("Performance: CPU", SIDEBAR), ...click("Performance", MORE), inside(".kd-performance")],
  "stop-a-runaway-process": [...click("Stop process…", ".kd-performance"), ...click("Stop", ".kd-performance")],
  "newer-build": [inside(".kd-newer, .kd-newer-about")],
  "send-feedback": [...press("{window.feedback}", { menu: true }), ...press("{leader} {space.feedback}")],
  zoom: [...press("⌘+ · ⌘= · ⌘− · ⌘-", { menu: true })],
  "a-view-that-failed": [...click("Show it again")],
};
