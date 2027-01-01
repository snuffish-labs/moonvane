// What help says of each part of a view (issue 2833), and the section of the guide that says more: the one list of which part
// links where. `npm run docs:site` fails on a section that is no longer there.

interface Part {
  title: string;
  /** Two sentences at most. `{queue.skip}` is a shortcut's key as it is bound, any other `{J}` a key that can't change. */
  says: string;
  /** Under `docs/`, without `.md`. */
  page: string;
  /** Its `##` heading there; null for what stands before the first one. */
  heading: string | null;
}

const NEEDS_YOU = "guide/answer-from-needs-you";
const FIND = "guide/find-anything";
const PERFORMANCE = "guide/see-what-moonvane-uses";
const WORK = "guide/see-your-work-in-azure-devops";
const PIPELINES = "guide/watch-your-pipelines";
const TEAMMATES = "guide/review-a-teammates-pr";
const YOURS = "guide/work-through-comments-on-your-pr";
const SESSION = "guide/start-a-session";
const CHANGES = "guide/review-changes";

export const PARTS = {
  "needs-you": {
    title: "What waits here",
    says: "Everything that waits for you, from every session, with the open one beside the list. {window.needsYou} brings you here from anywhere in the window.",
    page: NEEDS_YOU,
    heading: null,
  },
  "needs-you.filters": {
    title: "Show one kind",
    says: "{⇥} shows the next filter and {⇧⇥} the one before. The number on each says how many wait under it.",
    page: NEEDS_YOU,
    heading: "Move through the queue",
  },
  "needs-you.sessions": {
    title: "What your sessions ask",
    says: "{J} and {K} open the next or previous card, and {queue.skip} skips to the next. Settings › Needs you & alerts says which comes first.",
    page: NEEDS_YOU,
    heading: "Move through the queue",
  },
  "needs-you.question": {
    title: "Answer a card",
    says: "Pick an option with {1–9}, or {question.recommended} for the one Claude recommends. No option is picked for you. {⌘↵} sends it.",
    page: NEEDS_YOU,
    heading: "Answer a card",
  },
  "needs-you.surface": {
    title: "Answer a card",
    says: "Pick one of the surface's choices with {1–9}, or {question.recommended} for the recommended one. Open in session is where you can reply on it.",
    page: NEEDS_YOU,
    heading: "Answer a card",
  },
  "needs-you.card": {
    title: "Answer a card",
    says: "Read what it asks for, then answer with the buttons under it. Open takes you to the session it came from.",
    page: NEEDS_YOU,
    heading: "Answer a card",
  },
  "needs-you.mentions": {
    title: "Someone mentioned you",
    says: "Open it to answer where it was written, or take it off the list with {queue.notNow}.",
    page: NEEDS_YOU,
    heading: "Mentions on work items",
  },
  "needs-you.builds": {
    title: "Builds that failed",
    says: "The latest build on a branch of yours failed. {⌘↵} starts a session that fixes it, and {queue.log} opens its log.",
    page: NEEDS_YOU,
    heading: "Failed builds on your branches",
  },
  "needs-you.cloud": {
    title: "Cloud sessions that ask",
    says: "A session on claude.ai waits for your answer. Open on claude.ai takes you there.",
    page: NEEDS_YOU,
    heading: "Questions from cloud sessions",
  },
  "needs-you.asked": {
    title: "Questions in a chat",
    says: "Claude ended a reply with a question instead of a card. Answer opens the chat, ready for you to write.",
    page: NEEDS_YOU,
    heading: "Questions Claude asked in the chat",
  },
  "needs-you.pushes": {
    title: "New pushes to review",
    says: "Someone pushed to a pull request you have a review session for. Open the review to see what the push answers.",
    page: NEEDS_YOU,
    heading: "Pushes to your reviews",
  },
  "needs-you.comments": {
    title: "Comments on your work",
    says: "A reviewer commented on a pull request of yours. Open the pull request to land on the first new comment.",
    page: NEEDS_YOU,
    heading: "Comments on your own pull requests",
  },
  "needs-you.quiet": {
    title: "Decided without you",
    says: "How often a coordinator went on because something you said covered the case. Click a row to see what it decided.",
    page: NEEDS_YOU,
    heading: "What a coordinator decided without you",
  },
  "needs-you.earlier": {
    title: "What left the queue",
    says: "What you answered before, and what went away by itself, newest first. Click a row to read it, or double-click to open its session.",
    page: NEEDS_YOU,
    heading: "See what you answered before",
  },
  history: {
    title: "Your past sessions",
    says: "Every session you had, newest first, with the picked one beside the list. {/} searches their titles, transcripts and handoffs.",
    page: FIND,
    heading: "Find a past session",
  },
  "history.filters": {
    title: "Show one kind",
    says: "{⇥} shows the next filter and {⇧⇥} the one before. A filter is here once there is something under it.",
    page: FIND,
    heading: "Find a past session",
  },
  "history.session": {
    title: "Go on from here",
    says: "Reopen goes on in the same conversation. Continue in a new session starts from a copy, and leaves this one as it was.",
    page: FIND,
    heading: "Go on from a past session",
  },
  "history.surface": {
    title: "Use it again",
    says: "What a session showed you, or what you picked in it. Open it in a session to go on from it, or copy it to keep it elsewhere.",
    page: FIND,
    heading: "Use a decision or surface again",
  },
  "history.plan": {
    title: "A plan you ran",
    says: "Its phases, each with its session and the handoff it wrote. Pick a handoff to ask its phase a question, or to start again from it.",
    page: "guide/run-a-plan-as-phases",
    heading: "Look back at a plan",
  },
  performance: {
    title: "What uses your computer",
    says: "The CPU and memory of each session and each part of MoonVane. 100 % is one core.",
    page: PERFORMANCE,
    heading: "See what uses the most now",
  },
  "performance.time": {
    title: "Look back",
    says: "{⇥} shows another time. {H} and {L} move the line, and the numbers are those at the line.",
    page: PERFORMANCE,
    heading: "Look back at a time",
  },
  "performance.improve": {
    title: "Have Claude look into it",
    says: "Starts a session in your clone of MoonVane with the readings of the time that shows. It looks for the cause and opens a pull request.",
    page: PERFORMANCE,
    heading: "Have Claude improve MoonVane",
  },
  "devops.tabs": {
    title: "The tabs of Work",
    says: "{⇥} shows the next tab and {⇧⇥} the one before. My work has your own items; the others have your team's sprint, your discussions, every item and the pipelines.",
    page: WORK,
    heading: null,
  },
  "devops.work": {
    title: "What is yours",
    says: "The items assigned to you, in groups by what they need. On a row, {↵} opens the item and {devops.start} starts a session on it.",
    page: WORK,
    heading: "Open your work",
  },
  "devops.failed": {
    title: "A build that failed",
    says: "An item stands here when its last build failed, or a comment on it waits for you. On a failed build's row, {L} opens it to why it failed.",
    page: WORK,
    heading: "Fix a failed build",
  },
  "devops.old": {
    title: "Nobody has touched these",
    says: "On a row, {L} asks whether the item is still yours to do. Keep it, or let go of it.",
    page: WORK,
    heading: "Keep an item nobody has touched, or let go of it",
  },
  "devops.sprint": {
    title: "Your team's sprint",
    says: "How far the sprint is, and what stands still in it. {[} and {]} go to the sprint before and after.",
    page: WORK,
    heading: "Follow your team's sprint",
  },
  "devops.threads": {
    title: "Who waits for whom",
    says: "Discussions that mention you, and those on your own items. {devops.nextDiscussion} goes to the next one that waits for you.",
    page: WORK,
    heading: "See who waits for whom",
  },
  "devops.all": {
    title: "Any item",
    says: "Every open item of your team's project, newest first. {devops.find} finds one by its title or number.",
    page: WORK,
    heading: "Find any item",
  },
  "devops.pipelines": {
    title: "What your pipelines run",
    says: "How each pipeline went last on each branch, whoever started it. MoonVane only reads them.",
    page: PIPELINES,
    heading: "Find a run",
  },
  "devops.runs": {
    title: "Why a run failed",
    says: "Pick a run to see the step it failed in, with its log. {devops.why} has Claude say why, and {devops.start} starts a session that fixes it.",
    page: PIPELINES,
    heading: "Find out why one failed",
  },
  "devops.item": {
    title: "A work item",
    says: "What waits for you stands first, then the item's own text. Start with Claude starts a session that has read it.",
    page: WORK,
    heading: "Read an item",
  },
  "devops.issue": {
    title: "An issue on GitHub",
    says: "It works as a work item does. Start with Claude starts a session that has read it.",
    page: WORK,
    heading: "Issues on GitHub",
  },
  "devops.text": {
    title: "Change the text",
    says: "{devops.edit} edits it. You see it as it was and as it becomes before anything is sent.",
    page: WORK,
    heading: "Edit a work item",
  },
  "devops.criteria": {
    title: "Is it done?",
    says: "Once there is an open pull request, Claude can read its branch and say which of these are met.",
    page: WORK,
    heading: "Check the acceptance criteria",
  },
  "devops.tasks": {
    title: "Break it into tasks",
    says: "Claude can suggest tasks for an item in a coming sprint. You change and tick them before any is created.",
    page: WORK,
    heading: "Break an item into tasks",
  },
  "devops.reply": {
    title: "Reply to your team",
    says: "{devops.reply} goes to the field, where {@} names someone. You see who gets the comment before it is posted as you.",
    page: WORK,
    heading: "Reply to your team",
  },
  "devops.move": {
    title: "Move it",
    says: "{devops.move} picks another state, or a sprint. You see everything that is sent before it goes.",
    page: WORK,
    heading: "Move a work item",
  },
  pulls: {
    title: "Which to look at next",
    says: "What to do next stands first, and each row says why. {window.pulls} brings you here from anywhere in the window.",
    page: TEAMMATES,
    heading: "Pick a pull request",
  },
  "pulls.tabs": {
    title: "Show only some",
    says: "{⇥} shows the next tab and {⇧⇥} the one before. View, beside them, groups the list another way.",
    page: TEAMMATES,
    heading: "Pick a pull request",
  },
  "pulls.picked": {
    title: "The picked one",
    says: "What it does, how its votes and checks stand, and what to read first. {↵} on its row opens it.",
    page: TEAMMATES,
    heading: "Pick a pull request",
  },
  "pulls.start": {
    title: "Have Claude start on it",
    says: "Something is in the way of this one of yours that Claude can work on. Nothing is pushed or sent: that stays with you.",
    page: TEAMMATES,
    heading: "Have Claude start on your own",
  },
  "pulls.merge": {
    title: "Merge it",
    says: "Merge… first shows who approved it and what will happen. Nothing is merged until you say so there.",
    page: TEAMMATES,
    heading: "Merge your own",
  },
  "pulls.ready": {
    title: "Mark it ready",
    says: "Mark ready… first shows who will be asked for a review. Nothing is sent until you say so there.",
    page: TEAMMATES,
    heading: "Mark your draft ready",
  },
  "review.tabs": {
    title: "The parts of a review",
    says: "{⇥} goes to the next tab and {⇧⇥} to the one before. Read the change in Files, and what was said about it in Threads.",
    page: TEAMMATES,
    heading: "Find your way in",
  },
  "review.overview": {
    title: "Get the picture first",
    says: "What it does, in Claude's words and the author's. Below that, Claude goes through the change step by step once it has read it.",
    page: TEAMMATES,
    heading: "Find your way in",
  },
  "review.finish": {
    title: "Finish your review",
    says: "Your comments and replies wait as drafts, which only you see. Finish review shows them, asks for your verdict and posts it all.",
    page: TEAMMATES,
    heading: "Finish your review",
  },
  "review.files": {
    title: "What to read",
    says: "A click goes to the file, and {review.viewed} marks it viewed. A Spark marks a file Claude suggests a comment on.",
    page: TEAMMATES,
    heading: "Read and comment",
  },
  "review.file": {
    title: "The file you are reading",
    says: "Why Claude put it where it is, who uses what it adds, and its threads. It follows you through the diffs.",
    page: TEAMMATES,
    heading: "Read and comment",
  },
  "review.findings": {
    title: "What a review skill found",
    says: "Only you see these until you add them. Add one to your review, edit it first, or discard it.",
    page: TEAMMATES,
    heading: "Have your team's review skill review it",
  },
  "review.threads": {
    title: "What was said",
    says: "Open, resolved and your own drafts. Replying to a thread or resolving it waits as a draft until you finish your review.",
    page: TEAMMATES,
    heading: "Settle threads",
  },
  "review.pushes": {
    title: "What a push changed",
    says: "Pick two pushes to compare, and Open in Files shows only what changed between them.",
    page: TEAMMATES,
    heading: "Compare pushes",
  },
  "yours.tabs": {
    title: "Your pull request",
    says: "{⇥} goes to the next tab and {⇧⇥} to the one before. Comments has what your reviewers wait for, and Checks what stops the merge.",
    page: YOURS,
    heading: "Open your pull request",
  },
  "yours.comments": {
    title: "Work through the comments",
    says: "Each open thread is a card, with the next step Claude suggests. Nothing is pushed or posted until you say so.",
    page: YOURS,
    heading: "Go through the comments",
  },
  "yours.checks": {
    title: "What stops the merge",
    says: "Every check on it, what stops the merge first. Where a build failed, a session can find the cause and fix it.",
    page: YOURS,
    heading: "See what stops the merge",
  },
  "yours.pushes": {
    title: "What you pushed",
    says: "Pick two pushes to compare, and Open in Files shows only what changed between them.",
    page: YOURS,
    heading: "Compare your pushes",
  },
  "yours.done": {
    title: "When you are done",
    says: "The commits a session made wait here until you push them. After that, tell your reviewers it is their turn.",
    page: YOURS,
    heading: "Push the fixes",
  },
  "session-review": {
    title: "Pick what to compare",
    says: "Each of these starts at another point and ends at the files as they are now. Since my review shows what is new since you last answered.",
    page: CHANGES,
    heading: "Pick what to compare",
  },
  "session-review.files": {
    title: "What to read",
    says: "A click goes to the file, and {review.viewed} marks it viewed. It loses the mark when it changes after that.",
    page: CHANGES,
    heading: "Read the files",
  },
  "session-review.send": {
    title: "Answer Claude",
    says: "Your comments wait as drafts. Request changes sends them all to Claude as one message, and Approve says it looks right.",
    page: CHANGES,
    heading: "Comment and send",
  },
  "cloud-review": {
    title: "A cloud session's changes",
    says: "What its branch changed, as it was last pushed. You can only read here: write to the session on claude.ai.",
    page: CHANGES,
    heading: "Review a cloud session",
  },
  "chat.turn": {
    title: "What Claude did",
    says: "Your message stands at the left with how its turn goes, and what Claude did at the right. Your next message folds this turn to a row.",
    page: SESSION,
    heading: "Read what a turn did",
  },
  "chat.did": {
    title: "Look closer",
    says: "Press a file or a command to see what changed in it or what it printed. All steps, in order has everything the turn did.",
    page: SESSION,
    heading: "Read what a turn did",
  },
  "chat.checklist": {
    title: "How far it is",
    says: "The steps Claude works through: what is done, what it is doing now and what is left.",
    page: SESSION,
    heading: "Follow its checklist",
  },
  "chat.card": {
    title: "Claude waits for you",
    says: "Answer it here, or from Needs you, which has the cards of all your sessions. Claude goes on once you have.",
    page: SESSION,
    heading: "Answer what it asks",
  },
  "chat.message": {
    title: "Write to Claude",
    says: "Type {/} for commands, or start with {!} to run something in the shell. {↑} in the empty box brings back an earlier message.",
    page: SESSION,
    heading: "Write to the session",
  },
  "chat.surface": {
    title: "What Claude shows",
    says: "A surface: something Claude made for you to look at or answer. {session.maximize} gives it the whole session, and Hide stage puts it away.",
    page: SESSION,
    heading: "Use what Claude shows",
  },
  "chat.app": {
    title: "Your app",
    says: "The web app you are building. Click and type in it as in a browser; Claude can use the same page.",
    page: "guide/watch-your-app-beside-a-session",
    heading: "Use the page",
  },
  "chat.other-app": {
    title: "An app Claude uses",
    says: "What Claude reads of it, as it works there. Stop ends Claude's turn.",
    page: "guide/let-claude-use-another-app",
    heading: "Stop it",
  },
  "chat.templates": {
    title: "Your templates",
    says: "The surfaces you kept as templates, the project's and your own. Use one to have Claude fill it in.",
    page: "guide/keep-surface-templates",
    heading: "Use a template in a session",
  },
  "chat.aside": {
    title: "Questions on the side",
    says: "Claude answers these from what the session knows, and they stay out of the conversation.",
    page: SESSION,
    heading: "Ask something on the side",
  },
  "chat.subagents": {
    title: "Claude's subagents",
    says: "Each works on a part of the task by itself. Click one to read its steps, or to tell Claude something about it.",
    page: SESSION,
    heading: "Follow its subagents",
  },
  "chat.sessions": {
    title: "The coordinator's sessions",
    says: "Every session it started and how each one does. It asks you when one needs something it can't decide.",
    page: "guide/work-with-a-coordinator",
    heading: "Leave it alone",
  },
  "chat.starting": {
    title: "How the start goes",
    says: "MoonVane goes through these before Claude Code takes a message. When one fails, the reason stands below: fix that, then start it again.",
    page: SESSION,
    heading: "When it doesn't start",
  },
} as const satisfies Record<string, Part>;

export type HelpPart = keyof typeof PARTS;
