// What is true of a pull request wherever it lives (decision 2054), as main and the window read it. Browser-safe (no Node
// imports), so the window and each source's sync process can import it.

import type { ChapterAt } from "./reads/big-read.js";
import type { Chapter, FirstRead } from "./reads/first-read.js";

export type { FixState, Unpushed } from "./clones/pull-clones.js";
export type { NewComment } from "./inbox/comments.js";
export type { PullEnd } from "./inbox/ends.js";
export { hostOfKey, numberOf, numberOfKey } from "./number.js";
export type { ChapterAt } from "./reads/big-read.js";
export type { Seen } from "./reads/changes.js";
export type {
  Chapter,
  FirstRead,
  FirstReadAsk,
  Missed,
  ReadSignals,
  Remark,
  Step,
  SuggestedComment,
} from "./reads/first-read.js";
export { isFirstReadContext, signalsOf } from "./reads/first-read.js";
export type {
  AskThread,
  BranchNews,
  NextStep,
  PushRead,
  PushReadAsk,
  ReviewPush,
  ThreadNote,
  ThreadSuggestion,
  ThreadsAsk,
} from "./reads/pull-ask.js";
export { NEXT_STEPS, newsOf } from "./reads/pull-ask.js";
export { isShown, landingOf, type Newer } from "./review/landing.js";
export type { SentReview } from "./review/posting.js";
export type { PullIteration, PushRange } from "./review/pushes.js";
export { quoteOf } from "./review/quote.js";
export type { PostAt, PostComment, PostOutcome, PostReply, PostSettle } from "./review/review.js";
export { WAITING_FOR_REVIEWER } from "./review/reviewer-tag.js";
export type { PullThread, ThreadComment, ThreadStatus } from "./review/threads.js";
export type { ViewedFile } from "./review/viewed.js";
export type {
  PipelineDefinition,
  PipelineInput,
  PipelineRun,
  RunDetails,
  RunJob,
  RunKey,
  RunLog,
  RunPart,
  RunState,
  RunsRead,
  TriggerPipeline,
} from "./runs/runs.js";
export { failedPart, isGoing, lastOfEach, queueOf, runKey } from "./runs/runs.js";
export type { ReplyDraft, Summary } from "./waits/discussion-words.js";
export { loginsOf } from "./waits/logins.js";
export type {
  BuildCause,
  CauseState,
  Discussion,
  ExplainedBuild,
  FailedBuild,
  FailedStep,
  ItemComment,
  ReadDiscussion,
  RichText,
  SetAside,
  WorkItemPerson,
} from "./waits/waits.js";

const BOT = /\b(renovate|dependabot)\b/i;
/** By the bot's name, or its branch: it can run as a pipeline's own account. */
export const byBot = (p: Pick<Pull, "author" | "source">) =>
  BOT.test(p.author.name) || /^(renovate|dependabot)\//i.test(p.source);

/** A reviewer's vote, as the host counts it. */
export type Vote = 10 | 5 | 0 | -5 | -10;

/** `declined`: their vote isn't waited for: they said they won't review it, or on GitHub reviewed it with only a comment. `avatar` names a person's picture for `pulls.avatar`, `organization/descriptor`; absent when it has none. `bot`: a program that reviews by itself, which nobody can ask on GitHub. */
export type Reviewer = {
  id: string;
  name: string;
  avatar?: string;
  vote: Vote;
  required: boolean;
  declined?: true;
  bot?: true;
};

/**
 * One branch policy that applies to a pull request, by the name the host gives it, and where it stands. Two can
 * share a name, never an `id`. `about` says whether it asks for a build, for reviewers' votes or for something else.
 * `build` is the number of the build a build policy last asked for; absent before it has, and on the others. `job` is
 * the check's own job in it on GitHub, where a build has a check for each.
 */
export type Policy = {
  id: string;
  name: string;
  about: "build" | "votes" | "other";
  state: "passed" | "failed" | "running";
  blocking: boolean;
  build?: number;
  job?: number;
};

/**
 * A pull request's build and branch policies: the build policies' outcome together (none when the branch has no build
 * policy), how many blocking policies pass of those that apply, and each of them. An error when the host wouldn't
 * say.
 */
export type Checks =
  | {
      build: "passed" | "failed" | "running" | "none";
      policies: { passed: number; required: number };
      list: Policy[];
    }
  | { error: string };

/** A pull request's size: its latest iteration's changed files and lines, or why the host wouldn't say. */
export type PullStats = { files: number; added: number; removed: number } | { error: string };

/**
 * A pull request's comment threads: how many are open (on your own, those others started), and of the threads you
 * started how many were answered: resolved, or with someone else's word last. `unanswered` is what you wrote last in the
 * oldest of the others. Or why the host wouldn't say.
 */
export type PullComments =
  { open: number; yours: { answered: number; all: number; unanswered?: string } } | { error: string };

/** A work item a pull request links; `title` is null when the host wouldn't give it. */
export type WorkItem = {
  id: number;
  title: string | null;
  /** Work item type when known (e.g. "Task", "User Story"). */
  type?: string;
  /** Open child tasks under this item when known. */
  openTasks?: { id: number; title: string | null }[];
  /** An issue's page on GitHub, where it can be in another repository than the pull request. */
  url?: string;
};

/**
 * What the author says about a pull request: the whole description (empty when there is none) and its linked work
 * items, with why their titles couldn't be read; or why the host wouldn't say.
 */
export type PullAbout = { description: string; workItems: WorkItem[]; titlesError: string | null } | { error: string };

/** The ways GitHub merges, in the order they are offered. */
export const MERGE_WAYS = ["squash", "merge", "rebase"] as const;
export type MergeWay = (typeof MERGE_WAYS)[number];

/** How GitHub merges a pull request into its target. */
export type HowToMerge = {
  /** The ways its repository allows, and the one to begin with: the one you used last. */
  ways: MergeWay[];
  first: MergeWay | null;
  /** GitHub deletes the branch itself once it is merged. */
  deletesBranch: boolean;
  /**
   * Where it stands with its target's merge queue; null where there is none. `place` is 1 for the first, and null just
   * after it was put there. `thrown` until it is put there again or gets a push.
   */
  queue: { state: "out" } | { state: "in"; place: number | null } | { state: "thrown"; why: string | null } | null;
  /** GitHub took your merge at this commit and is still at it, or has just merged it; absent otherwise. */
  sent?: true;
  /** You can't merge in its repository: someone else has to. */
  cannot?: true;
};

/**
 * What someone else put on your own pull request after it was approved, and nobody approved since. `pushed`: they pushed
 * it; else only who wrote its commits is known. `since` is the approved commit, null when it is gone, and `head` the last
 * one of theirs. `commits` is 0 when it isn't known how many are new, and `subject` one of theirs. `at` is ISO.
 */
export type LatePush = {
  by: string[];
  pushed: boolean;
  since: string | null;
  head: string;
  commits: number;
  subject: string | null;
  at: string | null;
};

/** One open pull request where you review or are the author. */
export type Pull = {
  /** Where it lives; absent for Azure DevOps. */
  host?: "github";
  organization: string;
  project: string;
  projectId: string;
  repository: string;
  repositoryId: string;
  id: number;
  title: string;
  author: { id: string; name: string; avatar?: string };
  /** ISO time. */
  created: string;
  draft: boolean;
  /** Branch names without `refs/heads/`. */
  source: string;
  /** The repository that has the source branch, `owner/name`, when it is a fork; null once that is deleted. */
  fork?: string | null;
  target: string;
  /** The source branch's latest commit: when it moves, the pull request changed. Null until the host has one. */
  head: string | null;
  /** Whether it conflicts with its target. Null while the host hasn't checked, or couldn't. */
  conflicts: boolean | null;
  /** Absent for Azure DevOps. */
  merging?: HowToMerge;
  reviewers: Reviewer[];
  checks: Checks;
  stats: PullStats;
  comments: PullComments;
  /** Its tags, by name. */
  tags: string[];
  about: PullAbout;
  /** The PR's page where it lives. */
  url: string;
  /**
   * Your identity id in this pull request's organization, as it signs you in there: an organization backed by
   * another directory (a guest account) knows you by another id than your profile's.
   */
  me: string;
  /**
   * The reviewer that asks you: yourself if you are named, else a team or group of yours. Its vote says whether this
   * still waits on you. Null for your own pull request.
   */
  askedAs: string | null;
  /** Absent when nobody else pushed to your own since it was approved; or why that isn't known. */
  late?: LatePush | { error: string };
};

/**
 * A pull request as a sync reads it. `votedOn` is the source branch's commit when you last voted, as the host's history
 * has it: null once you took the vote back, absent when the history has none of yours, or why it couldn't be read.
 */
export type SyncedPull = Pull & { votedOn?: string | null | { error: string } };

/**
 * An organization the sync couldn't fully read, with why. `partial` means its pull requests still came, with
 * something missing (such as PRs that ask only a team of yours); otherwise none of its pull requests came.
 */
export type SyncFailure = {
  organization: string;
  error: string;
  partial: boolean;
  /** Where it was; absent for Azure DevOps. */
  host?: "github";
  /** When what still shows of it was read, ISO, while newer reads fail. */
  from?: string;
};

/** A file with lines that may declare a name: its text at the pull request's commit, and those lines' numbers. */
export type FoundFile = { path: string; lines: string[]; at: number[] };

/**
 * Where a name may be declared in a pull request's code (plan RX18), the likeliest file first; `more` when there were
 * too many to send. `no-clone`: MoonVane has no copy of the pull request's commit yet.
 */
export type Definitions = { state: "found"; files: FoundFile[]; more: boolean } | { state: "no-clone" };

/**
 * Where a pull request sits in the inbox (plan M3, R3). waiting: you review and haven't voted. updated: you voted and
 * its source branch moved since. reviewed: you voted, nothing new. yours: you are the author.
 */
export type InboxGroup = "waiting" | "updated" | "reviewed" | "yours";

/**
 * What a big read has before it is done: its split, what the chapters it has read gave, and where it is with each. While
 * it runs `missed` has the chapters that failed.
 */
export type ReadSoFar = Pick<FirstRead, "order" | "comments" | "seen" | "missed"> & {
  chapters: Chapter[];
  at: ChapterAt[];
};

/**
 * Claude's first read of a pull request at its head (plan M3, F2): coming, running, done or why it failed. `rest` is there
 * while Claude reads the chapters a kept read missed: where it is with each. `so` is there once a big one is split, also
 * when it failed after that or is in line again.
 */
export type FirstReadState =
  | { state: "queued"; so?: ReadSoFar }
  | { state: "reading"; so?: ReadSoFar }
  | { state: "read"; read: FirstRead; rest?: ChapterAt[] }
  | { state: "failed"; error: string; so?: ReadSoFar };

/**
 * A pull request in the inbox; `firstRead` is null when none is kept or coming, as for your own. `toWorkThrough` is
 * how many open reviewer threads your own pull request has; null for a teammate's, or before its threads were read.
 * `viewed` is how many of its files to read you have viewed as they are now; absent when you marked none, or while its
 * files at this head aren't read yet.
 */
export type InboxPull = Pull & {
  group: InboxGroup;
  firstRead: FirstReadState | null;
  toWorkThrough: number | null;
  viewed?: { seen: number; files: number };
};
