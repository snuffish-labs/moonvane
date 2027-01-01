// Main-process IPC handlers for Azure DevOps pull requests & sign-in, usage, error banners, feedback, Needs you, and
// Settings. No Electron import: Electron APIs enter through narrow callbacks so unit tests exercise every handler directly.

import {
  type AzureDevOps,
  avatarRefOf,
  dropOf,
  inboxRepos,
  mergeOf,
  postLeftOf,
  postOf,
  signInOf,
  workItemKeyOf,
} from "@moonvane/azure-devops";
import type { Inbox, InboxPull, NamedRepo, NewComment, SprintRead } from "@moonvane/azure-devops/protocol";
import { type AnswerMsg, answerMsgOf, type SurfaceReplyMsg, surfaceReplyMsgOf } from "@moonvane/core/protocol";
import { type GitHub, gitHubLeftOf, gitHubMergeOf, gitHubReviewOf } from "@moonvane/github";
import { definitionAskOf, hostOfKey, numberOfKey, pullKeyOf, rangeOf, readReply, viewedMarkOf } from "@moonvane/pulls";
import type { Entries } from "../../shared/entries.js";
import type { ReviewReports } from "../../shared/findings.js";
import type { CodeLook } from "../../shared/settings.js";
import type { ErrorBannerQueue } from "../app/error-banner.js";
import type { Log } from "../app/log.js";
import type { LandingPulls } from "../coordinator/landing-pulls.js";
import { FEEDBACK_REPO, fileIssue, ghToken, type IssueParts, sendFeedback } from "../feedback/feedback-issue.js";
import type { NeedsYou } from "../needs-you/needs-you.js";
import type { ReviewPull } from "../sessions/sessions.js";
import type { spendFile } from "../sessions/spend.js";
import { type ClaudeAccountStore, claudeTokenOf } from "../settings/claude-token.js";
import type { MainSettings } from "../settings/main-settings.js";
import type { SkillReviews } from "./review-skills.js";
import { openSessionPull, sessionPull } from "./session-pull.js";

/** Non-modal runtime error banners (src/shared/ipc.ts's ErrorsBridge; written in src/preload/preload.cts too). */
const ERRORS_GET = "errors:get";
const ERRORS_DISMISS = "errors:dismiss";
/** A view of one of the windows that couldn't be drawn (MoonVaneBridge.viewFailed). */
const VIEW_FAILED = "view:failed";

/** Settings & daily spend read by the main window (Settings owns the rest). */
const USAGE_WARNING = "usage:warning";
const HANDOFF_AT = "handoff:at";
const SPINNER = "look:spinner";
const CODE_LOOK = "look:code";
const VIM = "keys:vim";
const USAGE_DAYS = "usage:days";

/** Send feedback (plan step 8): main shows the frozen window to the page, which sends back the report. */
const FEEDBACK_SEND = "feedback:send";
const FEEDBACK_ASK = "feedback:ask";

/** The PR inbox's invoke channels; pushes on `pulls:changed` and `pulls:comments-changed` stay in main.ts. */
const PULLS_GET = "pulls:get";
const PULLS_SYNC = "pulls:sync";
const PULLS_DIFF = "pulls:diff";
const PULLS_LINES = "pulls:lines";
const PULLS_IMAGE = "pulls:image";
const PULLS_DEFINITIONS = "pulls:definitions";
const PULLS_THREADS = "pulls:threads";
const PULLS_AVATAR = "pulls:avatar";
const PULLS_OWN = "pulls:own";
const PULLS_REVIEW = "pulls:review";
const PULLS_REPLY = "pulls:reply";
const PULLS_FIX_STATE = "pulls:fix-state";
const PULLS_PUSH = "pulls:push";
const PULLS_BRING_IN = "pulls:bring-in";
const PULLS_TARGET = "pulls:target";
const PULLS_WAITING = "pulls:waiting";
const PULLS_READY = "pulls:ready";
const PULLS_MERGE = "pulls:merge";
const PULLS_SUGGEST = "pulls:suggest";
const PULLS_COMMENTS = "pulls:comments";
const PULLS_FINDINGS = "pulls:findings";
const PULLS_SKILLS = "pulls:skills";
const PULLS_START_SKILL = "pulls:start-skill";
const PULLS_SEEN = "pulls:seen";
const PULLS_READ = "pulls:read";
const PULLS_READ_AGAIN = "pulls:read-again";
const PULLS_READ_NEXT = "pulls:read-next";
const PULLS_ITERATIONS = "pulls:iterations";
const PULLS_PUSH_READ = "pulls:push-read";
const PULLS_POST = "pulls:post";
const PULLS_POST_LEFT = "pulls:post-left";
const PULLS_LEFT_THREADS = "pulls:left-threads";
const PULLS_POSTED = "pulls:posted";
const PULLS_POSTED_PUT_AWAY = "pulls:posted-put-away";
const PULLS_VIEWED = "pulls:viewed";
const PULLS_MARK_VIEWED = "pulls:mark-viewed";

/** The Needs you queue's invoke channels (src/shared/ipc.ts's NeedsYouBridge; written in src/preload/preload.cts too). */
const NEEDS_YOU_GET = "needs-you:get";
const NEEDS_YOU_ANSWER = "needs-you:answer";
const NEEDS_YOU_HOLD = "needs-you:hold";
const NEEDS_YOU_UNDO = "needs-you:undo";
const NEEDS_YOU_SEND = "needs-you:send";
const NEEDS_YOU_OPEN = "needs-you:open";
const NEEDS_YOU_EARLIER_GET = "needs-you:earlier-get";

type PullKey = ReturnType<typeof pullKeyOf>;
type PushRange = NonNullable<ReturnType<typeof rangeOf>>;
type FrameEvent = { readonly senderFrame: { readonly url: string } | null };

/** The value's `range`, once `pullKeyOf` has checked the value is an object. */
export function rangeIn(value: unknown): PushRange | null {
  return rangeOf(typeof value === "object" && value !== null ? (value as Record<string, unknown>).range : undefined);
}

/** A git blob id the page sent to `pulls:lines` or `pulls:image`. */
export function parseBlob(blob: unknown): string {
  if (typeof blob !== "string") throw new Error("A blob id is text");
  return blob;
}

/** Pull key and whether it waits for a reviewer, for `pulls:waiting`. */
export function parseWaitingArg(value: unknown): { key: PullKey; on: boolean } {
  const key = pullKeyOf(value);
  const { on } = value as Record<string, unknown>;
  if (typeof on !== "boolean") throw new Error("Waiting for Reviewer is set or taken off");
  return { key, on };
}

/** Pull key and the last commit to push, for `pulls:push`. */
export function parsePushArg(value: unknown): { key: PullKey; head: string } {
  const key = pullKeyOf(value);
  const { head } = value as Record<string, unknown>;
  if (typeof head !== "string" || !/^[0-9a-f]{40,64}$/.test(head))
    throw new Error("Push needs the last commit you saw");
  return { key, head };
}

/** Pull key and required push range for `pulls:push-read`. */
export function parsePushReadArg(value: unknown): { key: PullKey; range: PushRange } {
  const key = pullKeyOf(value);
  const range = rangeIn(value);
  if (!range) throw new Error("Claude reads a push against another one");
  return { key, range };
}

/** A review skill to start on a pull request, and what you wrote after its name. */
function skillStartOf(value: unknown): { key: PullKey; name: string; more: string } {
  const { name, more } = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  if (typeof name !== "string" || typeof more !== "string") throw new Error("A review skill has a name");
  return { key: pullKeyOf(value), name, more };
}

/** A banner id the page sent to `errors:dismiss`. */
export function parseErrorId(id: unknown): string {
  if (typeof id !== "string") throw new Error("An error id must be a string");
  return id;
}

/** The most of a failed view's text the log takes, so that one can't push the rest out of it. */
const FAILURE_CHARS = 20_000;

/** The view and its error's text the page sent to `view:failed`. */
export function parseViewFailure(view: unknown, text: unknown): { view: string; text: string } {
  if (typeof view !== "string" || typeof text !== "string") throw new Error("A view's failure must be text");
  return { view: view.slice(0, 100), text: text.slice(0, FAILURE_CHARS) };
}

/** Session id and validated answer or surface reply payload for `needs-you:answer` and `needs-you:hold`. */
export function parseAnswerArg(
  sessionId: unknown,
  msg: unknown,
): { sessionId: string; answer: AnswerMsg | SurfaceReplyMsg } {
  const answer = answerMsgOf(msg) ?? surfaceReplyMsgOf(msg);
  if (typeof sessionId !== "string" || !answer) throw new Error("MoonVane got an answer it can't read.");
  return { sessionId, answer };
}

/** A card id the page sent to `needs-you:undo`. */
export function parseUndoCardId(cardId: unknown): string {
  if (typeof cardId !== "string") throw new Error("MoonVane got an undo it can't read.");
  return cardId;
}

/**
 * The user's own pull requests in Azure DevOps; null while the inbox has none to say, as when signed out or before this
 * run's first sync.
 */
export function yourPulls(inbox: Inbox): InboxPull[] | null {
  return inbox.state === "synced" && !inbox.kept ? inbox.pulls.filter((p) => p.group === "yours") : null;
}

/** The inbox's pull requests, for Settings › Accounts' Per-repo opt out. */
export function syncedPulls(inbox: Inbox): InboxPull[] {
  return inbox.state === "synced" ? inbox.pulls : [];
}

export interface ServePullsDeps {
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  devOps: Pick<
    AzureDevOps,
    | "state"
    | "pullFrom"
    | "diff"
    | "lines"
    | "image"
    | "definitions"
    | "threads"
    | "avatar"
    | "fixState"
    | "push"
    | "setWaiting"
    | "markReady"
    | "merge"
    | "seen"
    | "readYours"
    | "readAgain"
    | "readNext"
    | "suggest"
    | "bringIn"
    | "target"
    | "reply"
    | "own"
    | "review"
    | "iterations"
    | "readPush"
    | "post"
    | "postLeft"
    | "leftThreads"
    | "postedReviews"
    | "postedPutAway"
    | "readPullsNow"
    | "viewedFiles"
    | "markViewed"
  >;
  /** Has the pull requests on GitHub, when MoonVane uses it. */
  gitHub: Pick<
    GitHub,
    | "readNow"
    | "diff"
    | "merge"
    | "hasBlob"
    | "lines"
    | "image"
    | "definitions"
    | "threads"
    | "iterations"
    | "viewedFiles"
    | "markViewed"
    | "readYours"
    | "readAgain"
    | "readNext"
    | "readPush"
    | "review"
    | "post"
    | "leftThreads"
    | "postLeft"
    | "postedReviews"
    | "postedPutAway"
    | "own"
    | "target"
    | "fixState"
    | "push"
    | "bringIn"
    | "setWaiting"
    | "markReady"
    | "reply"
    | "suggest"
    | "seen"
  >;
  /** The reviewers' new comments on your own pull requests in both places. */
  comments: () => NewComment[];
  /** What review skills found in the pull requests you review. */
  findings: () => Promise<ReviewReports>;
  /** The review skills you can start on a pull request, and the way to start one (plan RV3). */
  skills: Pick<SkillReviews, "of" | "start">;
  /** Shows or starts the read-only session of a pull request `review` found; its id. */
  startReview: (found: NonNullable<ReturnType<AzureDevOps["review"]>>) => string;
  /** Shows or starts the session that works on your own pull request `own` found; its id. */
  startOwn: (found: NonNullable<ReturnType<AzureDevOps["own"]>>) => string;
  /** A review went out whole, vote and all. */
  reviewSent: (pull: PullKey) => void;
  /** The pull request of a review that no longer asks you, open as of the last sync; null for any other. */
  leftPull: (pull: PullKey) => ReviewPull | null;
  /** Has the page's own storage written to disk now; Chromium otherwise waits some seconds. */
  keepPageStorage: () => void;
  repoFileLink: MainSettings["repoFileLink"];
  repoCheckouts: () => MainSettings["current"]["repoCheckouts"];
  /** The pull requests of sessions' branches, on both hosts. */
  branchPulls: LandingPulls;
  sessionFolder?: (id: string) => { cwd: string; title?: string } | null;
  openExternal: (url: string) => Promise<void>;
}

/** The PR inbox for MoonVane's page; the pushes on `pulls:changed` follow. Each value is checked here, at the edge. */
export function servePulls(deps: ServePullsDeps): void {
  const {
    handle,
    devOps,
    gitHub,
    comments,
    findings,
    skills,
    startReview,
    startOwn,
    reviewSent,
    leftPull,
    keepPageStorage,
    repoFileLink,
    repoCheckouts,
    branchPulls,
    sessionFolder,
    openExternal,
  } = deps;

  /** Where a pull request is, which says so when it is gone from the list. */
  const at = (key: PullKey) => (hostOfKey(key) === "github" ? gitHub : devOps);
  const withBlob = (blob: string) => (gitHub.hasBlob(blob) ? gitHub : devOps);

  handle(PULLS_GET, () => devOps.state());
  handle(PULLS_SYNC, () => {
    gitHub.readNow();
    devOps.readPullsNow();
  });
  handle(PULLS_DIFF, (value) => {
    const key = pullKeyOf(value);
    return at(key).diff(key, rangeIn(value));
  });
  handle(PULLS_LINES, (value) => {
    const blob = parseBlob(value);
    return withBlob(blob).lines(blob);
  });
  handle(PULLS_IMAGE, (value) => {
    const blob = parseBlob(value);
    return withBlob(blob).image(blob);
  });
  handle(PULLS_DEFINITIONS, (value) => {
    const key = pullKeyOf(value);
    return at(key).definitions(key, definitionAskOf(value));
  });
  handle(PULLS_THREADS, (value) => {
    const key = pullKeyOf(value);
    return at(key).threads(key);
  });
  handle(PULLS_AVATAR, (value) => devOps.avatar(avatarRefOf(value)));
  handle(PULLS_FIX_STATE, (value) => {
    const key = pullKeyOf(value);
    return at(key).fixState(key);
  });
  handle(PULLS_PUSH, (value) => {
    const { key, head } = parsePushArg(value);
    return at(key).push(key, head);
  });
  handle(PULLS_WAITING, (value) => {
    const { key, on } = parseWaitingArg(value);
    return at(key).setWaiting(key, on);
  });
  handle(PULLS_READY, (value) => {
    const key = pullKeyOf(value);
    return at(key).markReady(key);
  });
  handle(PULLS_MERGE, (value) => {
    const key = pullKeyOf(value);
    return hostOfKey(key) === "github" ? gitHub.merge(key, gitHubMergeOf(value)) : devOps.merge(key, mergeOf(value));
  });
  handle(PULLS_COMMENTS, () => comments());
  handle(PULLS_FINDINGS, () => findings());
  handle(PULLS_SKILLS, (value) => skills.of(pullKeyOf(value)));
  handle(PULLS_START_SKILL, (value) => {
    const { key, name, more } = skillStartOf(value);
    return skills.start(key, name, more);
  });
  handle(PULLS_SEEN, (value) => {
    const key = pullKeyOf(value);
    return at(key).seen(key);
  });
  handle(PULLS_READ, (value) => {
    const key = pullKeyOf(value);
    return at(key).readYours(key);
  });
  handle(PULLS_READ_AGAIN, (value) => {
    const key = pullKeyOf(value);
    return at(key).readAgain(key);
  });
  handle(PULLS_READ_NEXT, (value) => {
    const key = pullKeyOf(value);
    return at(key).readNext(key);
  });
  handle(PULLS_SUGGEST, (value) => {
    const key = pullKeyOf(value);
    return at(key).suggest(key);
  });
  handle(PULLS_TARGET, (value) => {
    const key = pullKeyOf(value);
    return at(key).target(key);
  });
  handle(PULLS_BRING_IN, (value) => {
    const key = pullKeyOf(value);
    return at(key).bringIn(key);
  });
  handle(PULLS_REPLY, (value) => {
    const key = pullKeyOf(value);
    return at(key).reply(key, readReply(value));
  });
  handle(PULLS_OWN, (value) => {
    const key = pullKeyOf(value);
    const found = at(key).own(key);
    return found && startOwn(found);
  });
  handle(PULLS_REVIEW, (value) => {
    const key = pullKeyOf(value);
    const found = at(key).review(key);
    return found && startReview(found);
  });
  handle(PULLS_ITERATIONS, (value) => {
    const key = pullKeyOf(value);
    return at(key).iterations(key);
  });
  handle(PULLS_PUSH_READ, (value) => {
    const { key, range } = parsePushReadArg(value);
    return at(key).readPush(key, range);
  });
  handle(PULLS_VIEWED, (value) => {
    const key = pullKeyOf(value);
    return at(key).viewedFiles(key);
  });
  handle(PULLS_MARK_VIEWED, (value) => {
    const { key, files, on } = viewedMarkOf(value);
    return at(key).markViewed(key, files, on);
  });
  handle(PULLS_POST, async (value) => {
    const key = pullKeyOf(value);
    const outcome =
      hostOfKey(key) === "github"
        ? await gitHub.post(key, gitHubReviewOf(value))
        : await devOps.post(key, postOf(value));
    if (outcome.error === null && !outcome.newer) reviewSent(key);
    return outcome;
  });
  // The window can only name a review of yours; whether it is open and yours to post, `postLeft` asks where it lives.
  const left = (key: PullKey): ReviewPull => {
    const pull = leftPull(key);
    if (!pull) throw new Error(`${numberOfKey(key)} isn't a review whose pull request is open and no longer asks you`);
    return pull;
  };
  handle(PULLS_LEFT_THREADS, (value) => {
    const key = pullKeyOf(value);
    const pull = left(key);
    return hostOfKey(key) === "github" ? gitHub.leftThreads(pull) : devOps.leftThreads(key);
  });
  handle(PULLS_POST_LEFT, (value) => {
    const key = pullKeyOf(value);
    const pull = left(key);
    return hostOfKey(key) === "github"
      ? gitHub.postLeft(pull, gitHubLeftOf(value))
      : devOps.postLeft(key, pull.me, postLeftOf(value));
  });
  handle(PULLS_POSTED, async () => (await Promise.all([devOps.postedReviews(), gitHub.postedReviews()])).flat());
  handle(PULLS_POSTED_PUT_AWAY, async () => {
    keepPageStorage();
    await Promise.all([devOps.postedPutAway(), gitHub.postedPutAway()]);
  });
  handle("pulls:open-file", (repoKey, path, line) => openExternal(repoFileLink(repoKey, path, line)));
  handle("pulls:repo-checkouts", () => repoCheckouts());
  handle("pulls:session-pull", async (sessionId) => {
    if (typeof sessionId !== "string" || !sessionFolder) return null;
    const found = sessionFolder(sessionId);
    return found ? sessionPull(branchPulls, found.cwd, found.title) : null;
  });
  handle("pulls:session-open", async (sessionId, text) => {
    if (typeof sessionId !== "string" || !sessionFolder) throw new Error("No session to open a pull request from");
    const found = sessionFolder(sessionId);
    if (!found) throw new Error("This session doesn't have a branch to open a pull request from");
    return openSessionPull(branchPulls, found.cwd, text);
  });
}

export interface ServeDevOpsDeps<HandleEvent> {
  ipcMain: {
    handle(channel: string, listener: (e: HandleEvent, ...args: unknown[]) => unknown): void;
  };
  fromSettings: (e: HandleEvent) => boolean;
  devOps: Pick<AzureDevOps, "account" | "signIn" | "signOut" | "teams">;
}

/** Settings › Accounts: only MoonVane's page signs in and out, and it never sees the token again. */
export function serveDevOps<HandleEvent>(deps: ServeDevOpsDeps<HandleEvent>): void {
  const { ipcMain, fromSettings, devOps } = deps;

  ipcMain.handle("devops:account", (e) => {
    if (!fromSettings(e)) throw new Error("devops:account is only for MoonVane's page");
    return devOps.account();
  });
  ipcMain.handle("devops:sign-in", (e, value: unknown) => {
    if (!fromSettings(e)) throw new Error("devops:sign-in is only for MoonVane's page");
    return devOps.signIn(signInOf(value));
  });
  ipcMain.handle("devops:sign-out", (e, drops) => {
    if (!fromSettings(e)) throw new Error("devops:sign-out is only for MoonVane's page");
    return devOps.signOut(typeof drops === "number" ? drops : 0);
  });
  ipcMain.handle("devops:teams", (e) => {
    if (!fromSettings(e)) throw new Error("devops:teams is only for MoonVane's page");
    return devOps.teams();
  });
}

/** The sprint of the team you follow, for MoonVane's page. */
export function serveSprint(deps: {
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  devOps: Pick<AzureDevOps, "sprint" | "sprintSizes" | "knownSprint" | "teams" | "drop">;
  settings: Pick<MainSettings, "current" | "set">;
}): void {
  const { handle, devOps, settings } = deps;
  handle("sprint:team", () => settings.current.team);
  handle("sprint:read", async (id): Promise<SprintRead> => {
    if (id !== null && typeof id !== "string") throw new Error("sprint:read needs a sprint's id, or null");
    const { team } = settings.current;
    return team ? devOps.sprint(team, id) : { team: null, sprints: [], sprint: null };
  });
  handle("sprint:sizes", (ids) => {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
      throw new Error("sprint:sizes needs the sprints' ids");
    const { team } = settings.current;
    return team ? devOps.sprintSizes(team, ids) : {};
  });
  handle("sprint:drop", (key, drop) => devOps.drop(workItemKeyOf(key), dropOf(drop)));
  handle("sprint:known", () => {
    const { team } = settings.current;
    return team ? devOps.knownSprint(team) : null;
  });
  handle("sprint:teams", () => devOps.teams());
  handle("sprint:follow", (team) => settings.set("team", team));
  handle("sprint:looks", () => settings.current.sprintLooks);
  handle("sprint:look", (team, look) => settings.set("sprintLook", { team, look }));
  handle("work:kept", () => settings.current.keptItems);
  handle("work:keep", (item) => settings.set("keepItem", item));
}

export interface ServeClaudeAccountDeps<HandleEvent> {
  ipcMain: {
    handle(channel: string, listener: (e: HandleEvent, ...args: unknown[]) => unknown): void;
  };
  fromSettings: (e: HandleEvent) => boolean;
  claudeAccount: Pick<ClaudeAccountStore, "account" | "setToken" | "clearToken">;
  /** Whether Claude Code's own login pays for a session; rejects with why not. */
  checkLogin: () => Promise<unknown>;
  /** How many claude.ai connectors come with that login. */
  connectors: () => Promise<number>;
}

/** Settings › Accounts: only MoonVane's page reads or sets the Claude subscription token, never seeing it again. */
export function serveClaudeAccount<HandleEvent>(deps: ServeClaudeAccountDeps<HandleEvent>): void {
  const { ipcMain, fromSettings, claudeAccount, checkLogin, connectors } = deps;

  ipcMain.handle("claude:account", (e) => {
    if (!fromSettings(e)) throw new Error("claude:account is only for MoonVane's page");
    return claudeAccount.account();
  });
  ipcMain.handle("claude:set-token", (e, token: unknown) => {
    if (!fromSettings(e)) throw new Error("claude:set-token is only for MoonVane's page");
    return claudeAccount.setToken(claudeTokenOf(token));
  });
  ipcMain.handle("claude:clear-token", (e) => {
    if (!fromSettings(e)) throw new Error("claude:clear-token is only for MoonVane's page");
    return claudeAccount.clearToken();
  });
  ipcMain.handle("claude:check-login", async (e) => {
    if (!fromSettings(e)) throw new Error("claude:check-login is only for MoonVane's page");
    // Who the login is stays in main: the page only says that it works.
    await checkLogin();
  });
  ipcMain.handle("claude:connectors", (e) => {
    if (!fromSettings(e)) throw new Error("claude:connectors is only for MoonVane's page");
    return connectors();
  });
}

export interface ServeUsageDeps {
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  settings: {
    usageWarning: () => MainSettings["current"]["usageWarning"];
    handoffAt: () => MainSettings["current"]["handoffAt"];
    workingSpinner: () => MainSettings["current"]["workingSpinner"];
    codeLook: () => CodeLook;
    vimKeys: () => ReturnType<MainSettings["vimKeys"]>;
  };
  spend: Pick<ReturnType<typeof spendFile>, "days">;
  now?: () => number;
}

/** The MoonVane settings and daily spend the main window reads; Settings owns the rest. */
export function serveUsage(deps: ServeUsageDeps): void {
  const { handle, settings, spend } = deps;
  const now = deps.now ?? (() => Date.now());

  handle(USAGE_WARNING, () => settings.usageWarning());
  handle(HANDOFF_AT, () => settings.handoffAt());
  handle(SPINNER, () => settings.workingSpinner());
  handle(CODE_LOOK, () => settings.codeLook());
  handle(VIM, () => settings.vimKeys());
  handle(USAGE_DAYS, () => spend.days(now()));
}

export interface ServeErrorsDeps<E> {
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  errorBanners: Pick<ErrorBannerQueue, "list" | "dismiss">;
  ipcMain: { handle(channel: string, listener: (e: E, ...args: unknown[]) => unknown): void };
  /** Whether a call comes from a page of MoonVane's: the window, Settings or the answer panel. */
  fromOurs: (e: E) => boolean;
  log: Pick<Log, "error">;
}

/**
 * Non-modal runtime error banners for the main window (buffered initial list and dismissal), and the log line of a view
 * that couldn't be drawn, from any of the windows.
 */
export function serveErrors<E>(deps: ServeErrorsDeps<E>): void {
  const { handle, errorBanners, ipcMain, fromOurs, log } = deps;

  handle(ERRORS_GET, () => errorBanners.list());
  handle(ERRORS_DISMISS, (id) => {
    errorBanners.dismiss(parseErrorId(id));
  });
  ipcMain.handle(VIEW_FAILED, (e, view, text) => {
    if (!fromOurs(e)) throw new Error(`${VIEW_FAILED} is only for MoonVane's windows`);
    const failed = parseViewFailure(view, text);
    return log.error(`showing ${failed.view}`, failed.text);
  });
}

export interface ServeFeedbackDeps<OnEvent extends FrameEvent> {
  ipcMain: {
    on(channel: string, listener: (e: OnEvent, ...args: unknown[]) => void): void;
  };
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  fromPage: (e: OnEvent) => boolean;
  openFeedback: () => void;
  feedbackDir: () => string;
  home: string;
  version: () => Promise<string>;
  diagnostics: () => Promise<string>;
  log: Log;
  file?: (parts: IssueParts) => Promise<{ number: number; url: string }>;
  send?: typeof sendFeedback;
}

/** Feedback IPC: page shortcut (`feedback:ask`) and report submission (`feedback:send`). */
export function serveFeedback<OnEvent extends FrameEvent>(deps: ServeFeedbackDeps<OnEvent>): void {
  const { ipcMain, handle, fromPage, openFeedback, feedbackDir, home, version, diagnostics, log } = deps;
  const submit = deps.send ?? sendFeedback;
  const file =
    deps.file ??
    (async (parts: IssueParts) => fileIssue("https://api.github.com", FEEDBACK_REPO, await ghToken(), parts));

  // Space f (decision 0016) asks from the page what Help › Send feedback… does from the menu.
  ipcMain.on(FEEDBACK_ASK, (e) => {
    if (fromPage(e)) return void openFeedback();
    log.warn(`refused ${FEEDBACK_ASK} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  handle(FEEDBACK_SEND, (value) =>
    submit(value, {
      dir: feedbackDir(),
      home,
      version,
      diagnostics,
      file,
      log,
    }),
  );
}

export interface ServeNeedsYouDeps<HandleEvent extends FrameEvent> {
  ipcMain: {
    handle(channel: string, listener: (e: HandleEvent, ...args: unknown[]) => unknown): void;
  };
  fromPage: (e: HandleEvent) => boolean;
  fromPanel: (e: HandleEvent) => boolean;
  entries: Pick<Entries, "list">;
  needsYou: Pick<NeedsYou, "sending" | "earlier" | "answer" | "hold" | "undo" | "sendNow">;
  queueOrder: () => MainSettings["current"]["queueOrder"];
  hidePanel: () => void;
  jumpTo: (id: string | null) => void;
  log: Log;
}

/** The Needs you queue for the window (plan step 4): read it, answer a card in it, and ⌘J through it. */
export function serveNeedsYou<HandleEvent extends FrameEvent>(deps: ServeNeedsYouDeps<HandleEvent>): void {
  const { ipcMain, fromPage, fromPanel, entries, needsYou, queueOrder, hidePanel, jumpTo, log } = deps;

  const refuse = (e: HandleEvent, what: string): never => {
    log.warn(`refused ${what} to ${e.senderFrame?.url ?? "a frame that is gone"}`);
    throw new Error(`MoonVane refused ${what}: it may come only from its window.`);
  };

  ipcMain.handle(NEEDS_YOU_GET, (e) =>
    fromPage(e) || fromPanel(e)
      ? { waiting: entries.list, sending: needsYou.sending, order: queueOrder() }
      : refuse(e, "the Needs you queue"),
  );
  ipcMain.handle(NEEDS_YOU_ANSWER, (e, sessionId: unknown, msg: unknown) => {
    if (!fromPage(e) && !fromPanel(e)) return refuse(e, "an answer");
    const a = parseAnswerArg(sessionId, msg);
    return needsYou.answer(a.sessionId, a.answer);
  });
  ipcMain.handle(NEEDS_YOU_HOLD, (e, sessionId: unknown, msg: unknown) => {
    if (!fromPage(e)) return refuse(e, "an answer");
    const a = parseAnswerArg(sessionId, msg);
    return needsYou.hold(a.sessionId, a.answer);
  });
  ipcMain.handle(NEEDS_YOU_EARLIER_GET, (e) =>
    fromPage(e) ? needsYou.earlier : refuse(e, "Needs you's earlier asks"),
  );
  ipcMain.handle(NEEDS_YOU_OPEN, (e, id: unknown) => {
    if (!fromPanel(e)) return refuse(e, "opening the window");
    hidePanel();
    jumpTo(typeof id === "string" ? id : null);
  });
  ipcMain.handle(NEEDS_YOU_UNDO, (e, cardId: unknown) => {
    if (!fromPage(e)) return refuse(e, "an undo");
    return needsYou.undo(parseUndoCardId(cardId));
  });
  ipcMain.handle(NEEDS_YOU_SEND, (e, sessionId: unknown, cardId: unknown) => {
    if (!fromPage(e)) return refuse(e, "a held answer to send");
    if (typeof sessionId !== "string" || typeof cardId !== "string")
      throw new Error("MoonVane got a held answer to send that it can't read.");
    needsYou.sendNow(sessionId, cardId);
  });
}

export interface ServeSettingsDeps<HandleEvent> {
  ipcMain: {
    handle(channel: string, listener: (e: HandleEvent, ...args: unknown[]) => unknown): void;
  };
  fromSettings: (e: HandleEvent) => boolean;
  settingsStore: Pick<
    MainSettings,
    | "projects"
    | "setProject"
    | "defaultEffort"
    | "openKeyMap"
    | "openLibraryFolder"
    | "listenForKey"
    | "snapshot"
    | "set"
    | "checkRepoKey"
    | "setRepoCheckout"
  >;
  repositories: () => NamedRepo[];
  revealLogs: () => void;
  showAbout: () => void;
  writeDiagnostics: () => Promise<void>;
  pickRepoCheckout: () => Promise<string | null>;
}

/** Settings' IPC: every channel checks `fromSettings(e)` before reading or changing settings. */
export function serveSettings<HandleEvent>(deps: ServeSettingsDeps<HandleEvent>): void {
  const {
    ipcMain,
    fromSettings,
    settingsStore,
    repositories,
    revealLogs,
    showAbout,
    writeDiagnostics,
    pickRepoCheckout,
  } = deps;

  ipcMain.handle("settings:reveal-logs", (e) => {
    if (!fromSettings(e)) throw new Error("settings:reveal-logs is only for MoonVane's page");
    revealLogs();
  });
  ipcMain.handle("settings:about", (e) => {
    if (!fromSettings(e)) throw new Error("settings:about is only for MoonVane's page");
    showAbout();
  });
  ipcMain.handle("settings:copy-diagnostics", (e) => {
    if (!fromSettings(e)) throw new Error("settings:copy-diagnostics is only for MoonVane's page");
    return writeDiagnostics();
  });
  ipcMain.handle("settings:projects", (e) => {
    if (!fromSettings(e)) throw new Error("settings:projects is only for MoonVane's page");
    return settingsStore.projects();
  });
  ipcMain.handle("settings:set-project", (e, arg: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:set-project is only for MoonVane's page");
    return settingsStore.setProject(arg);
  });
  ipcMain.handle("settings:open-keys", (e) => {
    if (!fromSettings(e)) throw new Error("settings:open-keys is only for MoonVane's page");
    return settingsStore.openKeyMap();
  });
  ipcMain.handle("settings:open-library", (e) => {
    if (!fromSettings(e)) throw new Error("settings:open-library is only for MoonVane's page");
    return settingsStore.openLibraryFolder();
  });
  ipcMain.handle("settings:listen-for-key", (e, on: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:listen-for-key is only for MoonVane's page");
    return settingsStore.listenForKey(on === true);
  });
  ipcMain.handle("settings:get", (e) => {
    if (!fromSettings(e)) throw new Error("settings:get is only for MoonVane's page");
    return settingsStore.snapshot();
  });
  ipcMain.handle("settings:effort", (e) => {
    if (!fromSettings(e)) throw new Error("settings:effort is only for MoonVane's page");
    return settingsStore.defaultEffort();
  });
  ipcMain.handle("settings:repos", (e) => {
    if (!fromSettings(e)) throw new Error("settings:repos is only for MoonVane's page");
    return inboxRepos(repositories());
  });
  ipcMain.handle("settings:set", (e, key: unknown, value: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:set is only for MoonVane's page");
    return settingsStore.set(key, value);
  });
  ipcMain.handle("settings:pick-repo-checkout", async (e, key: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:pick-repo-checkout is only for MoonVane's page");
    settingsStore.checkRepoKey(key);
    const picked = await pickRepoCheckout();
    if (picked) await settingsStore.setRepoCheckout(key, picked);
    return picked;
  });
}
