// GitHub in MoonVane (plan GH2, decision 2054): whether it may use the CLI's sign-in, the sync process, and what was read
// from the repositories you track. No Electron import: main passes the fork in.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blobBase64, blobLines, type FileDiff, withGenerated } from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import type { HostProcess } from "@moonvane/core/host-ask";
import {
  addedComments,
  allSeen,
  type BranchNews,
  bringInFix,
  checkoutFix,
  checkoutPull,
  commentsKey,
  type DefinitionAsk,
  type Ended,
  FirstReads,
  fetchTarget,
  findDefinitions,
  firstReadContext,
  fixDir,
  fixState,
  type GroupedPull,
  inPullWorktree,
  KeptEnds,
  type NewComment,
  newComments,
  PostingReviews,
  type PostOutcome,
  type PostReply,
  type PullEnd,
  type PullKey,
  type PushRead,
  pruneCheckouts,
  pullOfWorktree,
  pushFix,
  type ReplyDraft,
  readSeenComments,
  readyToSolve,
  reopenedContext,
  repairCheckouts,
  runKey,
  type SeenComments,
  type SentReview,
  type Summary,
  type ThreadSuggestion,
  type Unpushed,
  unpushed,
  type ViewedFile,
  ViewedFiles,
  viewedKey,
  worktreeDir,
  writeSeenComments,
} from "@moonvane/pulls";
import {
  askThreads,
  CodeReads,
  NO_READING,
  type Progress,
  type PullCode,
  type PullSession,
  type ReadPush,
  readable,
} from "@moonvane/pulls/code-reads";
import type {
  BuildCause,
  Definitions,
  Discussion,
  InboxPull,
  PipelineDefinition,
  PullIteration,
  PullThread,
  PushRange,
  RunDetails,
  RunKey,
  RunLog,
  RunsRead,
  SetAside,
  TriggerPipeline,
} from "@moonvane/pulls/protocol";
import { whoAmI } from "./account/account.js";
import { readRepositories } from "./account/repositories.js";
import { RateLimited } from "./api/ask.js";
import { readChanged } from "./issues/changed.js";
import { readIssue } from "./issues/issue.js";
import { linkablesFor, milestonesIn, peopleOf, teamOf } from "./issues/issue-names.js";
import { IssueWords } from "./issues/issue-words.js";
import { type Changed, type Commented, changeIssue, commentOn } from "./issues/issue-write.js";
import { KeptIssues } from "./issues/kept-issues.js";
import { searchIssues } from "./issues/search.js";
import { makeSubIssues, suggestedOf, suggestRequest } from "./issues/sub-issues.js";
import type {
  ChangeTry,
  CommentTries,
  FoundIssues,
  GitHubAccount,
  GitHubStandUp,
  GitHubState,
  IssueChange,
  IssueDetails,
  IssueKey,
  IssuePerson,
  IssueRow,
  IssueSearch,
  KnownIssue,
  LinkableOnGitHub,
  NewSubIssue,
  Repositories,
  SubIssuesMade,
  SuggestedIssue,
} from "./protocol.js";
import { type BranchOf, type PullOf, pullFrom } from "./pulls/branch-pull.js";
import { askEnd, type LeftPull, openPull } from "./pulls/ends.js";
import { BranchLeft, type GitHubMergeAsk, type GitHubMergeState, mergeOnGitHub } from "./pulls/merge.js";
import { type DraftPull, type OpenedPull, openDraft } from "./pulls/open-pull.js";
import { type Placement, placeOnGitHub } from "./pulls/place.js";
import {
  type GitHubLeft,
  type GitHubReview,
  postReady,
  postReply,
  postToGitHub,
  postWaiting,
  stepOnGitHub,
} from "./pulls/post.js";
import { branchOf, gitOf, PullPushes, type ReadPull } from "./pulls/pushes.js";
import { pullThreads } from "./pulls/threads.js";
import {
  cancelRun,
  type KnownRuns,
  noRunsKnown,
  readDefinitions,
  readJobs,
  readLog,
  readRuns,
  rerunRun,
  triggerRun,
} from "./runs/runs.js";
import { GitHubSync, type SyncChild } from "./sync-child.js";
import { Waits } from "./waits/waits.js";

/** What this needs of main's log. `error` logs and returns the message as the user sees it, with its error id. */
type GitHubLog = { info(text: string): void; warn(text: string): void; error(context: string, err: unknown): string };

/** Whether a comment on your whole pull request may wait for an answer: a person's, with none of yours after it. */
const asksYou = (pull: Pick<InboxPull, "author">, { comments: [said] }: PullThread, later: PullThread[]) =>
  !said?.bot && !later.some((t) => t.status === "comment" && t.comments[0]?.authorId === pull.author.id);

/** By then GitHub's search has long found a new pull request. */
const SEARCH_LAGS = 30 * 60_000;

export class GitHub {
  private readonly sync: GitHubSync;
  private on = false;
  private read: {
    account: GitHubAccount;
    at: string;
    tracked: string[];
    pulls: GroupedPull[];
    issues: IssueRow[];
    missing: string[];
    missingIssues: string[];
  } | null = null;
  private error: string | null = null;
  /** MoonVane's clones of the repositories, apart from Azure DevOps', whose sync removes the worktrees it doesn't know. */
  private readonly clones: string;
  private readonly pushes: PullPushes;
  private readonly viewed: ViewedFiles;
  private readonly ends: KeptEnds;
  private readonly posting: PostingReviews;
  private readonly reads: CodeReads;
  private readonly firstReads: FirstReads;
  private readonly keptIssues: KeptIssues;
  private readonly waits: Waits;
  private words: IssueWords;
  /** Claude's reads of pushes, by the push: each costs a read of code. */
  private readonly pushReads = new Map<string, Promise<ReadPush>>();
  /** Claude's next steps on your own, by the pull request, its head and what was said. */
  private readonly suggestions = new Map<string, Promise<ThreadSuggestion[]>>();
  /** Your pull requests being merged now, by `viewedKey`: each merge is sent once. */
  private readonly merging = new Set<string>();
  /** The commit of each merge GitHub took long over, by `viewedKey`, unless it came to nothing. */
  private readonly slow = new Map<string, string>();
  /** Pull requests that no longer ask you, by `viewedKey`, while your drafts go there: each is sent once. */
  private readonly postingLeft = new Set<string>();
  /** Reviewers' comments on your own pull requests that you haven't seen. */
  private fresh: NewComment[] = [];
  private readonly commentsFile: string;
  /** Settles once the last change of that file is written, or has failed. */
  private seenChanged: Promise<void> = Promise.resolve();
  /** The files to read in a pull request at a head, by `viewedKey`, as its last whole diff had them. */
  private readonly toRead = new Map<string, { head: string | null; files: ViewedFile[] }>();
  /** The clone that has each file version a diff named. */
  private readonly blobs = new Map<string, string>();
  /** The search for a definition running now or last. */
  private search: AbortController | null = null;
  /** What is known of the runs, which are asked for again and again. */
  private knownRuns: KnownRuns = noRunsKnown();
  /** When MoonVane opened each pull request that the search may not find yet, by its id in GraphQL. */
  private readonly opened = new Map<string, number>();
  /** Why a step of a run failed, as you asked Claude, by the run, its job and the step. */
  private readonly runCauses = new Map<string, Promise<BuildCause>>();

  constructor(
    private readonly deps: {
      /** The profile folder, whose `github` folder has the clones, first-reads.json, issues.json, mentions.json, pull-ends.json, pull-comments.json, pull-posting.json and pull-viewed.json. */
      profile: string;
      /** Whether MoonVane uses the CLI's sign-in, and the repositories you track, by id, as they are now. */
      settings: () => { gitHub: boolean; tracked: Record<string, string> };
      /** The CLI's token, asked for each time and never kept. */
      token: () => Promise<string>;
      forkSync: () => SyncChild;
      /** Forks Claude's read-only host (decision 0007) in a pull request's worktree. */
      forkHost: (cwd: string) => HostProcess;
      /** Settings › Accounts' Code in PRs and branches, Per-repo opt out and Discussions, as they are now. */
      readSettings: () => { readCode: boolean; neverRead: Record<string, string>; readDiscussions: boolean };
      /** The folders of the open review sessions, whose worktrees stay when their pull requests leave the list. */
      reviewFolders: () => readonly string[];
      fetch: typeof fetch;
      /** `added`: the discussions a read found you mentioned in since the last one. */
      onChange: (state: GitHubState, added: readonly Discussion[]) => void;
      /** The reviewers' new comments changed; `added` are those a read just found. */
      onComments: (added: NewComment[]) => void;
      /** What went wrong with a merge that GitHub was still at when `merge` answered; it can be merged all the same. */
      onMergeFailed: (why: string) => void;
      log: GitHubLog;
    },
  ) {
    const folder = join(deps.profile, "github");
    this.clones = join(folder, "pull-clones");
    this.commentsFile = join(folder, "pull-comments.json");
    this.pushes = new PullPushes(this.clones, deps.fetch);
    this.viewed = new ViewedFiles(join(folder, "pull-viewed.json"));
    this.ends = new KeptEnds(join(folder, "pull-ends.json"));
    this.posting = new PostingReviews(
      join(folder, "pull-posting.json"),
      (what, err) => deps.log.error(`${what} on GitHub`, err),
      stepOnGitHub,
    );
    this.reads = new CodeReads({ forkHost: deps.forkHost, log: deps.log, mayRead: (pull) => this.mayRead(pull) });
    this.firstReads = new FirstReads(
      join(folder, "first-reads.json"),
      (pull, progress) =>
        this.firstRead(pull, progress).catch((err: unknown) => {
          deps.log.error(`Claude's first read of pull request #${pull.id}`, err);
          throw err;
        }),
      () => this.tell(),
    );
    this.keptIssues = new KeptIssues(join(folder, "issues.json"), (err) =>
      deps.log.error("keeping your issues on GitHub for offline", err),
    );
    this.words = this.newWords();
    this.waits = new Waits({
      file: join(folder, "mentions.json"),
      reads: this.reads,
      // Settings names a repository by its owner, and a run is told by the repository's full name.
      mayRead: ({ organization, repositoryId }) =>
        this.mayRead({ organization: organization.split("/")[0] ?? "", repositoryId }),
      changed: () => this.tell(),
      log: deps.log,
    });
    this.sync = new GitHubSync(
      deps.forkSync,
      async () => {
        this.waits.asked();
        const token = await deps.token();
        for (const [node, at] of this.opened) if (Date.now() - at > SEARCH_LAGS) this.opened.delete(node);
        return { token, tracked: deps.settings().tracked, opened: [...this.opened.keys()] };
      },
      {
        read: (read) => {
          const at = new Date().toISOString();
          if (read.account.login !== this.login()) this.words = this.newWords();
          this.read = { ...read, at, issues: this.keptIssues.read(read.account.login, at, read.issues) };
          this.error = null;
          this.wantReads();
          const added = this.waits.read(read, Object.values(deps.settings().tracked));
          this.tell(added.filter((d) => !this.isOnYours(d)));
          this.countViewed(read).catch((err: unknown) =>
            deps.log.error("forgetting the files you viewed in closed pull requests on GitHub", err),
          );
          this.findNewComments(read).catch((err: unknown) =>
            deps.log.error("reading new comments on your pull requests on GitHub", err),
          );
          // One can be gone from the list only because GitHub left a repository out.
          if (read.missing.length === 0)
            pruneCheckouts(this.clones, read.pulls, deps.reviewFolders).catch((err: unknown) =>
              deps.log.error("removing old worktrees of pull requests on GitHub", err),
            );
        },
        failed: (error) => {
          this.error = error;
          this.tell();
        },
      },
    );
  }

  /** Reads what the last launch kept, before the first read. */
  async load(): Promise<void> {
    const { log, profile } = this.deps;
    await mkdir(join(profile, "github"), { recursive: true }).catch((err: unknown) =>
      log.error("making GitHub's folder", err),
    );
    await Promise.all([
      this.viewed.load().catch((err: unknown) => log.error("reading github/pull-viewed.json", err)),
      this.ends.load().catch((err: unknown) => log.error("reading github/pull-ends.json", err)),
      this.keptIssues.load().catch((err: unknown) => log.error("reading github/issues.json", err)),
      this.firstReads.load().catch((err: unknown) => log.error("reading github/first-reads.json", err)),
      this.waits.load().catch((err: unknown) => log.error("reading github/mentions.json", err)),
      repairCheckouts(this.clones).catch((err: unknown) => log.error("repairing worktrees of GitHub's", err)),
    ]);
  }

  /** Does what Settings says now: at launch, and after each change there. */
  follow(): void {
    const { gitHub } = this.deps.settings();
    if (gitHub && this.on) void this.sync.sync();
    else if (gitHub) {
      this.on = true;
      this.sync.start();
    } else {
      this.on = false;
      this.sync.stop();
      this.read = null;
      this.error = null;
      this.keptIssues.forget();
      this.words = this.newWords();
      this.waits.forget();
      this.firstReads.want([], []);
      this.firstReads.stop();
      this.setFresh([]);
      // Turned on again, it may be with someone else's sign-in.
      this.knownRuns = noRunsKnown();
      this.runCauses.clear();
    }
    this.tell();
  }

  /** Settings changed what Claude may read. */
  readSettingsChanged(): void {
    if (!this.read) return;
    this.wantReads();
    this.waits.want();
    this.tell();
  }

  /** Queues the first reads of what waits on you; reads of what Claude may no longer read are forgotten. */
  private wantReads(): void {
    const { tracked } = this.deps.settings();
    const { pulls = [], missing = [] } = this.read ?? {};
    // GitHub doesn't always say whose it left out, so then every read is kept.
    const untold = missing.length === 0 ? [] : Object.values(tracked).map((name) => name.split("/")[0] ?? name);
    this.firstReads.want(
      pulls.filter((p) => p.repositoryId in tracked && this.mayRead(p)),
      untold,
    );
  }

  /** Whether Settings › Accounts lets Claude read code in a pull request's repository. */
  mayRead(pull: Pick<PullKey, "organization" | "repositoryId">): boolean {
    const { readCode, neverRead } = this.deps.readSettings();
    return readCode && readable([pull], neverRead).length > 0;
  }

  /** Reads again now, unless GitHub said to wait. */
  readNow(): void {
    if (this.on) void this.sync.sync();
  }

  /** An issue with all its page shows, read now (plan GH8). */
  async issue(key: IssueKey): Promise<IssueDetails> {
    const issue = await this.whileOn((token) => readIssue(key, token, this.deps.fetch));
    if (this.on) this.keptIssues.opened(issue);
    return issue;
  }

  /** What `question` brings with the CLI's token, unless MoonVane doesn't use GitHub or was told to wait. */
  private async whileOn<T>(question: (token: string) => Promise<T>): Promise<T> {
    if (!this.on) throw new Error("MoonVane doesn't use GitHub. Turn it on in Settings › Accounts.");
    return this.sync.unlessHeld(async () => question(await this.deps.token()));
  }

  // A write to GitHub: only your Send on the sheet that shows the comment leads here (decision 0059).
  comment(key: IssueKey, words: string, before: CommentTries | null): Promise<Commented> {
    return this.whileOn((token) => commentOn(key, words, before, token, this.deps.fetch));
  }

  // A write to GitHub: only your Send on the sheet that shows the change leads here (decision 0059).
  change(key: IssueKey, change: IssueChange, before: ChangeTry[]): Promise<Changed> {
    return this.whileOn((token) => changeIssue(key, change, before, token, this.deps.fetch));
  }

  /**
   * The sub-issues Claude suggests for an issue, from it as it is now. `discussion`: whether it may read what was said.
   * Nothing is created.
   */
  async suggestSubIssues(key: IssueKey, discussion: boolean): Promise<SuggestedIssue[]> {
    const issue = await this.issue(key);
    return this.alone((cwd) => this.reads.ask(suggestRequest(cwd, issue, discussion), suggestedOf));
  }

  /** Runs `ask` in an empty folder, for what needs no code. */
  private async alone<T>(ask: (cwd: string) => Promise<T>): Promise<T> {
    const cwd = await mkdtemp(join(tmpdir(), "moonvane-issue-"));
    try {
      return await ask(cwd);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  private newWords(): IssueWords {
    return new IssueWords({
      known: (key) => this.knownIssue(key)?.item ?? null,
      mayRead: () => this.deps.readSettings().readDiscussions,
      ask: (request, parse) => this.reads.ask(request, parse),
      alone: (ask) => this.alone(ask),
      pull: (key) => {
        const pull = this.find(key);
        return pull && this.mayRead(pull) ? pull : null;
      },
      inCode: (pull, ask) =>
        this.whileOn((token) => this.reads.read(pull, this.codeOf(pull, null, token), ({ cwd }) => ask(cwd))),
    });
  }

  /** Claude drafts your reply to an issue you opened. Nothing is sent. */
  draftReply(key: IssueKey, anyway: boolean): Promise<ReplyDraft> {
    return this.forYou((words) => words.draft(key, anyway));
  }

  /** Claude sums up an opened issue's discussion, up to and with the comment `upTo`; null when it may read none. */
  sumUp(key: IssueKey, upTo: number): Promise<Summary | null> {
    return this.forYou((words) => words.sumUp(key, upTo));
  }

  /** What Claude answers, unless someone else is signed in by then, or MoonVane no longer uses GitHub. */
  private async forYou<T>(ask: (words: IssueWords) => Promise<T>): Promise<T> {
    const { words } = this;
    const said = await ask(words);
    if (words !== this.words) throw new Error("The GitHub sign-in changed while Claude read.");
    return said;
  }

  // A write to GitHub: only Create on the sheet that shows them leads here (decision 0059).
  async createSubIssues(key: IssueKey, children: number[], wanted: NewSubIssue[]): Promise<SubIssuesMade> {
    if (!this.knownIssue(key)) throw new Error(`#${key.id} isn't open`);
    const sent = await this.whileOn((token) => makeSubIssues(key, children, wanted, token, this.deps.fetch));
    const says = `github: sub-issues of ${key.organization}#${key.id} are ${sent.state}, ${sent.made.length} made`;
    if (sent.state === "sent") this.deps.log.info(says);
    else this.deps.log.warn(`${says}: ${sent.error}`);
    if (sent.made.length > 0) this.readNow();
    return sent;
  }

  /** The people a comment can name with its `@`: those the repository's issues can be given to. */
  people(key: IssueKey): Promise<{ id: string; name: string; you?: true }[]> {
    return this.whileOn((token) => peopleOf(key, token, this.deps.fetch));
  }

  /** Those its repository's issues can be given to, by the names people read. */
  teammates(key: IssueKey): Promise<IssuePerson[]> {
    return this.whileOn((token) => teamOf(key, token, this.deps.fetch));
  }

  /** Its repository's open milestones, the one due first on top, with the path an issue in it has. */
  async milestones(key: IssueKey): Promise<{ kind: "milestone"; name: string; path: string }[]> {
    const all = await this.whileOn((token) => milestonesIn(key, token, this.deps.fetch));
    const [, repository] = key.organization.split("/");
    return all.map(({ title }) => ({ kind: "milestone", name: title, path: `${repository}\\${title}` }));
  }

  /** The issues and pull requests of its repository that `#` may mean: by a number, or by words in the title. */
  linkables(key: IssueKey, query: string): Promise<LinkableOnGitHub[]> {
    return this.whileOn((token) => linkablesFor(key, query, token, this.deps.fetch));
  }

  /** Whose issues are shown, before GitHub has said so in this launch too; null when nobody's are. */
  login(): string | null {
    return this.read?.account.login ?? this.keptIssues.login();
  }

  /** Not now to a mention, or that taken back; rejects when that couldn't be kept for the next launch. */
  async setAside(what: SetAside): Promise<void> {
    await this.waits.setAside(what);
  }

  /** An issue as it was read last; null for one you haven't opened. */
  knownIssue(key: IssueKey): KnownIssue | null {
    return this.keptIssues.known(key);
  }

  /**
   * What there is to find in the repositories you track, or `within` one of them by its full name; null when MoonVane
   * doesn't use GitHub, or you don't track that one.
   */
  async findIssues(search: IssueSearch, after: string | null, within: string | null): Promise<FoundIssues | null> {
    if (!this.on) return null;
    const tracked = Object.values(this.deps.settings().tracked);
    const names = within === null ? tracked : tracked.filter((name) => name.toLowerCase() === within.toLowerCase());
    if (within !== null && names.length === 0) return null;
    return this.sync.unlessHeld(async () =>
      searchIssues(names, search, after, await this.deps.token(), this.deps.fetch),
    );
  }

  /** The last runs in the repositories you track, whoever started them; null when MoonVane doesn't use GitHub. */
  async runs(): Promise<RunsRead | null> {
    if (!this.on) return null;
    const { tracked } = this.deps.settings();
    return this.whileOn((token) => readRuns(tracked, token, this.deps.fetch, this.knownRuns));
  }

  /** What the last read of the runs that worked brought; null before one did. */
  lastRuns(): RunsRead | null {
    return this.knownRuns.last;
  }

  /** The repositories those runs are of, for Settings to keep Claude out of. */
  runRepositories() {
    return (this.lastRuns()?.runs ?? []).map(({ organization, project, repositoryId, repository }) => ({
      ...{ organization: organization.split("/")[0] ?? "", project, repositoryId, repository },
      host: "github" as const,
    }));
  }

  /** A run's jobs and their steps, as they stand now. */
  async jobs(run: RunKey): Promise<RunDetails> {
    const claudeReads = this.readsRun(run);
    return { jobs: await this.whileOn((token) => readJobs(run, token, this.deps.fetch, this.knownRuns)), claudeReads };
  }

  /** The log of a job that ended, or of one step of it. */
  async runLog(run: RunKey, job: string, step: string | null): Promise<RunLog> {
    this.readsRun(run);
    return this.whileOn((token) => readLog(run, job, step, token, this.deps.fetch));
  }

  /** Why a step of a run failed, or its job when `step` is null: Claude reads its log, once and only when you ask. */
  async explainRun(run: RunKey, job: string, step: string | null): Promise<BuildCause> {
    if (!this.readsRun(run)) throw new Error(NO_READING);
    const key = JSON.stringify([runKey(run), job, step]);
    const before = this.runCauses.get(key);
    if (before !== undefined) return before;
    const cause = this.runLog(run, job, step).then((log) => this.waits.explain(log));
    this.runCauses.set(key, cause);
    // One that failed is asked again.
    cause.catch(() => this.runCauses.delete(key));
    return cause;
  }

  /** Re-runs a workflow run's failed jobs or all jobs (plan PA2). */
  async rerunRun(run: RunKey, failedOnly: boolean): Promise<void> {
    this.readsRun(run);
    await this.whileOn((token) => rerunRun(run, failedOnly, token, this.deps.fetch));
  }

  /** Cancels a queued or running workflow run (plan PA2). */
  async cancelRun(run: RunKey): Promise<void> {
    this.readsRun(run);
    await this.whileOn((token) => cancelRun(run, token, this.deps.fetch));
  }

  /** Active workflows in tracked repositories that support manual dispatch (plan PA2). */
  async pipelineDefinitions(): Promise<PipelineDefinition[]> {
    if (!this.on) return [];
    const { tracked } = this.deps.settings();
    if (Object.keys(tracked).length === 0) return [];
    return this.whileOn((token) => readDefinitions(tracked, token, this.deps.fetch, this.knownRuns));
  }

  /** Starts a workflow_dispatch run on the given branch and inputs (plan PA2). */
  async triggerPipeline(req: TriggerPipeline): Promise<void> {
    this.readsRun({ organization: req.organization, project: req.project, id: req.pipelineId });
    await this.whileOn((token) => triggerRun(req, token, this.deps.fetch));
  }

  /** Whether Claude may read a run's logs. Throws for a repository you don't track: its name goes into an address. */
  private readsRun({ organization }: RunKey): boolean {
    const [repositoryId] = Object.entries(this.deps.settings().tracked).find(([, name]) => name === organization) ?? [];
    if (repositoryId === undefined) throw new Error("MoonVane doesn't follow that repository");
    return this.mayRead({ organization: organization.split("/")[0] ?? "", repositoryId });
  }

  /** What you did since `since` and have open, for the stand-up (plan GH9); null when MoonVane doesn't use GitHub. */
  async standUp(since: Date): Promise<GitHubStandUp | null> {
    if (!this.on) return null;
    const tracked = Object.keys(this.deps.settings().tracked);
    const gaps: string[] = [];
    const { issues: changed } = await this.sync
      .unlessHeld(async () => readChanged(since, tracked, await this.deps.token(), this.deps.fetch))
      .then(
        (read) => {
          if (read.missing.length > 0) gaps.push(`Some issues on GitHub are left out: ${read.missing.join(" ")}`);
          return read;
        },
        (err: unknown) => {
          const why = err instanceof Error ? err.message : String(err);
          gaps.push(`What changed in your issues on GitHub is left out: ${why}`);
          return { issues: [] };
        },
      );
    const state = this.state();
    const read = state.state === "on" ? state.read : null;
    if (!read)
      gaps.push(`Your open issues and pull requests on GitHub are left out: ${this.error ?? "they aren't read yet."}`);
    else if (this.error !== null)
      gaps.push(`Your open issues and pull requests on GitHub are from an earlier read: ${this.error}`);
    if (read && read.missing.length > 0)
      gaps.push(`Some pull requests on GitHub are left out: ${read.missing.join(" ")}`);
    if (read && read.missingIssues.length > 0)
      gaps.push(
        `Some of your open issues on GitHub are left out or from an earlier read: ${read.missingIssues.join(" ")}`,
      );
    const yours = (read?.open ?? []).filter((p) => p.group === "yours");
    const pulls = readable(yours, this.deps.readSettings().neverRead);
    return { changed, open: read?.issues ?? [], pulls, gaps };
  }

  /** Stops the sync process for good, as at quit. */
  stop(): void {
    this.sync.stop();
  }

  /** Who the CLI is signed in as, asked of GitHub; rejects with what to do when MoonVane can't use it. */
  async account(): Promise<GitHubAccount> {
    return this.sync.unlessHeld(async () => whoAmI(await this.deps.token(), this.deps.fetch));
  }

  /** The repositories you can choose to track, the last pushed to first. */
  async repositories(): Promise<Repositories> {
    return this.sync.unlessHeld(async () => readRepositories(await this.deps.token(), this.deps.fetch));
  }

  state(): GitHubState {
    if (!this.on) return { state: "off" };
    if (!this.read) {
      const last = this.keptIssues.issues();
      const { tracked } = this.deps.settings();
      const kept = last && { ...last, issues: last.issues.filter((i) => i.repositoryId in tracked) };
      return { state: "on", read: null, ...(kept && { kept }), error: this.error };
    }
    const { account, at, missing, missingIssues } = this.read;
    // What you stopped tracking is gone at once, not at the next read.
    const { tracked } = this.deps.settings();
    const pulls = Object.fromEntries(this.read.tracked.filter((id) => id in tracked).map((id) => [id, 0]));
    // One your drafts are going to isn't listed until they are out: its review would offer what is sent already.
    const isListed = (p: GroupedPull) => p.repositoryId in tracked && !this.postingLeft.has(viewedKey(p));
    const open = this.read.pulls.filter(isListed).map((p) => this.inInbox(p));
    for (const { repositoryId: id } of open) pulls[id] = (pulls[id] ?? 0) + 1;
    const issues = this.read.issues.filter((i) => i.repositoryId in tracked);
    const waits = this.waits.in(tracked);
    const discussions = waits.discussions.filter((d) => !this.isOnYours(d));
    const read = { account, at, pulls, open, issues, missing, missingIssues, ...waits, discussions };
    return { state: "on", read, error: this.error };
  }

  /** A mention on your own open pull request: Needs you has it already, as one of its new comments. */
  private isOnYours({ pull, repositoryId, id }: Discussion): boolean {
    const isIt = (p: GroupedPull) => p.group === "yours" && p.repositoryId === repositoryId && p.id === id;
    return pull === true && (this.read?.pulls.some(isIt) ?? false);
  }

  private tell(added: readonly Discussion[] = []): void {
    this.deps.onChange(this.state(), added);
  }

  /** As the list has it. */
  private inInbox(pull: GroupedPull): InboxPull {
    return {
      ...pull,
      firstRead: this.firstReads.stateOf(pull),
      toWorkThrough: pull.group === "yours" && !("error" in pull.comments) ? pull.comments.open : null,
      ...this.viewedOf(pull),
      ...(pull.merging &&
        this.slow.get(viewedKey(pull)) === pull.head && { merging: { ...pull.merging, sent: true as const } }),
    };
  }

  private find(key: PullKey): InboxPull | undefined {
    const state = this.state();
    const open = state.state === "on" ? state.read?.open : undefined;
    return open?.find((p) => viewedKey(p) === viewedKey(key));
  }

  /** A pull request the window names: it can only ask for one MoonVane read. */
  private pull(key: PullKey): InboxPull {
    const pull = this.find(key);
    if (!pull) throw new Error("That pull request isn't in the list any more");
    return pull;
  }

  /** What `question` brings of a pull request, with the CLI's token. */
  private async ofPull<T>(key: PullKey, question: (pull: InboxPull, token: string) => Promise<T>): Promise<T> {
    const pull = this.pull(key);
    return this.sync.unlessHeld(async () => question(pull, await this.deps.token()));
  }

  /** The pull request's changed files, or those of the pushes in `range`. */
  async diff(key: PullKey, range: PushRange | null): Promise<FileDiff[]> {
    return this.ofPull(key, async (pull, token) => {
      const { repo, files: changed } = await this.pushes.diff(pull, range, token);
      for (const blob of changed.flatMap((f) => [f.blob, f.oldBlob])) if (blob) this.blobs.set(blob, repo);
      // Where a read made a worktree, its .gitattributes say which files are generated.
      const tree = worktreeDir(this.clones, pull);
      const files = existsSync(join(tree, ".git")) ? await withGenerated(tree, changed) : changed;
      if (!range) this.keepToRead(pull, files);
      return files;
    });
  }

  private keepToRead(pull: InboxPull, files: readonly FileDiff[]): void {
    const toRead = files.filter((f) => !isGenerated(f)).map(({ path, blob }) => ({ path, blob }));
    this.toRead.set(viewedKey(pull), { head: pull.head, files: toRead });
    if (this.viewed.of(pull).length > 0) this.tell();
  }

  /** Whether a diff here named this version of a file. */
  hasBlob(blob: string): boolean {
    return this.blobs.has(blob);
  }

  private cloneWith(blob: string): string {
    const repo = this.blobs.get(blob);
    if (!repo) throw new Error("No diff has that version of a file");
    return repo;
  }

  /** A file version's lines. */
  async lines(blob: string): Promise<string[]> {
    return blobLines(this.cloneWith(blob), blob);
  }

  /** A picture's bytes in base64. */
  async image(blob: string): Promise<string> {
    return blobBase64(this.cloneWith(blob), blob);
  }

  /** Where a name in a pull request's code may be declared, from the clone. A new search cancels the one before. */
  async definitions(key: PullKey, ask: DefinitionAsk): Promise<Definitions> {
    const pull = this.pull(key);
    this.search?.abort();
    this.search = new AbortController();
    return findDefinitions(this.clones, pull, ask, this.search.signal);
  }

  /** The pull request's pushes, oldest first. */
  async iterations(key: PullKey): Promise<PullIteration[]> {
    return this.ofPull(key, (pull, token) => this.pushes.list(pull, token));
  }

  async threads(key: PullKey): Promise<PullThread[]> {
    return this.ofPull(key, async (pull, token) =>
      pullThreads(pull, await this.pushes.list(pull, token), token, this.deps.fetch),
    );
  }

  // A write to GitHub: only the user's Post sends it, for a pull request in the list.
  async post(key: PullKey, review: GitHubReview): Promise<PostOutcome> {
    if (this.pull(key).group === "yours" && review.vote !== "comment")
      throw new Error("GitHub takes only comments on your own pull request");
    try {
      return await this.ofPull(key, async (pull, token) => {
        const me = await this.stillYou(token);
        const at = await this.placed(pull, review, token);
        return "commit" in at ? this.sendReview({ ...pull, me }, at, review, token) : at;
      });
    } finally {
      // It moves in the list, or has the push that stopped the post.
      this.readNow();
    }
  }

  /** Where the review goes; or what came since, with nothing posted, when the window hasn't told of that push. */
  private async placed(pull: ReadPull, review: GitHubReview, token: string): Promise<Placement | PostOutcome> {
    const { comments, seen } = review;
    const onLines = comments.filter((c) => c.thread === undefined);
    const at = await placeOnGitHub(await this.pushes.now(pull, token), { ...review, comments: onLines });
    if (!at.newer || at.newer.head === seen) return at;
    // A reply stays in its thread.
    const replies = comments.slice(onLines.length).map(({ path, line }) => ({ path, line }));
    const newer = { ...at.newer, landings: [...at.newer.landings, ...replies] };
    return { posted: 0, settled: 0, error: null, unsure: false, newer };
  }

  /** Sends a review that has its place, keeping how far it has come. */
  private async sendReview(
    pull: ReadPull,
    at: Placement,
    review: GitHubReview,
    token: string,
    votes: true | "never" = true,
  ): Promise<PostOutcome> {
    const { comments, settles } = review;
    const { organization, repositoryId, id } = pull;
    const name = `${pull.organization}/${pull.repository} #${pull.id}`;
    const progress = await this.posting.start({ organization, repositoryId, id }, comments, settles, votes);
    const { until, ...went } = await postToGitHub(pull, at, review, token, this.deps.fetch, progress.sent).catch(
      async (err: unknown) => {
        await progress.ended(0, 0, null);
        throw err;
      },
    );
    if (until !== undefined) this.sync.hold(until);
    const error =
      went.error === null ? null : this.deps.log.error(`posting a review on ${name}`, new Error(went.error));
    await progress.ended(went.posted, went.settled, went.unsure ? error : null);
    this.deps.log.info(
      `github: posted ${went.posted} of ${comments.length} comments and resolved ${went.settled} threads on ${name}`,
    );
    return { ...went, error };
  }

  /** The threads on an open pull request that no longer asks you: your drafts can answer some of them. */
  async leftThreads(left: LeftPull): Promise<PullThread[]> {
    this.needOn();
    return this.sync.unlessHeld(async () => {
      const token = await this.deps.token();
      const pull = await openPull(left, await this.stillYou(token), token, this.deps.fetch);
      return pullThreads(pull, [], token, this.deps.fetch);
    });
  }

  // A write to GitHub: only Post on a review whose pull request no longer asks you sends it (#2148), with no verdict. The
  // list doesn't have that one, so GitHub says now whether it is open.
  async postLeft(left: LeftPull, review: GitHubLeft): Promise<PostOutcome> {
    this.needOn();
    const at = viewedKey(left);
    if (this.find(left)) throw new Error(`#${left.id} asks you for a review again: post from its review`);
    if (this.postingLeft.has(at)) throw new Error(`Your drafts on #${left.id} are being posted already`);
    this.postingLeft.add(at);
    try {
      return await this.sync.unlessHeld(async () => {
        // It would go on the latest push, where its line number can be other code.
        if (review.comments.some((c) => c.thread === undefined && c.head === undefined))
          throw new Error("One of the comments doesn't say which push it was written on");
        const token = await this.deps.token();
        const me = await this.stillYou(token);
        if (me !== left.me) throw new Error("The GitHub CLI is signed in as someone else than this review began as");
        const pull = await openPull(left, me, token, this.deps.fetch);
        const comments = { ...review, vote: "comment" as const };
        const placed = await this.placed(pull, comments, token);
        if (!("commit" in placed)) return placed;
        // Its window doesn't have the code, so only here can it learn that a comment won't stand on its line.
        const quoted = placed.quoted.length;
        if (quoted > 0 && !placed.newer && review.seen !== placed.commit)
          return { posted: 0, settled: 0, error: null, unsure: false, aside: { head: placed.commit, quoted } };
        return this.sendReview(pull, placed, comments, token, "never");
      });
    } finally {
      this.postingLeft.delete(at);
      // It can have been merged, or ask you again. The list is read before it is told, so the window has dropped what went
      // out by then.
      this.readNow();
    }
  }

  /** A pull request that left the list is asked about only while Settings says that GitHub may be. */
  private needOn(): void {
    if (!this.on) throw new Error("GitHub is turned off in Settings");
  }

  /** Your own pull request in the list. */
  private yours(key: PullKey): InboxPull {
    const pull = this.pull(key);
    if (pull.group !== "yours")
      throw new Error(`#${pull.id} isn't yours: only your own pull requests are worked on here`);
    return pull;
  }

  /** What `work` does with the branch of your own pull request, in its session's worktree. */
  private async onBranch<T>(
    key: PullKey,
    work: (pull: InboxPull, auth: string, remote: string, token: string) => Promise<T>,
  ): Promise<T> {
    this.yours(key);
    return this.ofPull(key, async (pull, token) => {
      const { auth, remote } = branchOf(pull, token);
      return work(pull, auth, remote, token);
    });
  }

  /**
   * Your own pull request to work on in a session: the folder its worktree has, and what puts its branch there. The
   * session commits there, and only Push sends anything back. Null when Settings › Accounts has Claude read no code in
   * its repository, so no session may start.
   */
  own(key: PullKey): PullSession | null {
    const pull = this.yours(key);
    if (!this.mayRead(pull)) return null;
    const checkout = () => this.onBranch(key, (now, auth, remote) => checkoutFix(this.clones, now, auth, remote));
    return { pull, cwd: fixDir(this.clones, pull), checkout };
  }

  /** Your own pull request's branch made ready for its session to merge the target; the ref that has the target. */
  async target(key: PullKey): Promise<string> {
    if (!this.mayRead(this.yours(key))) throw new Error(NO_READING);
    return this.onBranch(key, (pull, auth, remote, token) =>
      readyToSolve(this.clones, pull, auth, remote, gitOf(pull, token).remote),
    );
  }

  async fixState(key: PullKey) {
    return this.onBranch(key, (pull, auth, remote) => fixState(this.clones, pull, auth, remote));
  }

  async bringIn(key: PullKey): Promise<void> {
    return this.onBranch(key, (pull, auth, remote) => bringInFix(this.clones, pull, auth, remote));
  }

  // A write to GitHub: only your Push sends the fix branch, and never forced (decision 0023).
  async push(key: PullKey, head: string): Promise<void> {
    await this.onBranch(key, async (pull, auth, remote, token) => {
      await this.stillYou(token);
      await pushFix(this.clones, pull, auth, head, remote);
      this.deps.log.info(
        `github: pushed the fixes to ${pull.source} on ${pull.organization}/${pull.repository} #${pull.id}`,
      );
    });
    this.readNow();
  }

  /** What the session of your own pull request never pushed; null when it can't be read, which the log says. */
  async unpushed(pull: PullKey): Promise<Unpushed | null> {
    try {
      return await unpushed(this.clones, pull);
    } catch (err) {
      this.deps.log.error(`reading what the session of pull request #${pull.id} never pushed`, err);
      return null;
    }
  }

  // A write to GitHub: only your Reply sends it, in a reviewer's thread on your own pull request.
  reply(key: PullKey, reply: PostReply): Promise<void> {
    const what = `replying in thread ${reply.thread}`;
    return this.write(key, what, (pull, token) => postReply(pull, reply, token, this.deps.fetch));
  }

  // A write to GitHub: only you set the label Waiting for Reviewer on your own pull request, or take it off.
  async setWaiting(key: PullKey, on: boolean): Promise<void> {
    const what = on ? "setting Waiting for Reviewer" : "taking off Waiting for Reviewer";
    try {
      await this.write(key, what, (pull, token) => postWaiting(pull, on, token, this.deps.fetch));
    } finally {
      // Without an answer, the read tells whether the label is there.
      this.readNow();
    }
  }

  // A write to GitHub: only you mark your own draft ready, which asks its reviewers.
  async markReady(key: PullKey): Promise<void> {
    try {
      await this.write(key, "marking it ready for review", (pull, token) => postReady(pull, token, this.deps.fetch));
    } finally {
      // Without an answer, the read tells whether it is still a draft.
      this.readNow();
    }
  }

  // A write to GitHub: only your press on a button that says it opens a draft may lead here (decision 0088).
  async openDraft(ask: DraftPull): Promise<Omit<OpenedPull, "node">> {
    const { node, ...opened } = await this.whileOn((token) => openDraft(ask, token, this.deps.fetch));
    const how = opened.already ? "found" : ask.ready ? "opened" : "opened draft";
    this.deps.log.info(`github: ${how} pull request ${opened.pull.id} from ${ask.source}`);
    this.opened.set(node, Date.now());
    this.readNow();
    return opened;
  }

  /** The pull request of a branch, asked now: no read has it when you don't track the repository, or once it ended. */
  async pullFrom(branch: BranchOf): Promise<PullOf | null> {
    return this.whileOn((token) => pullFrom(branch, token, this.deps.fetch));
  }

  // A write to GitHub: only the button of the merge dialog sends it, for your own pull request (decision 0061).
  async merge(key: PullKey, ask: GitHubMergeAsk): Promise<GitHubMergeState> {
    const at = viewedKey(this.yours(key));
    if (this.merging.has(at)) throw new Error(`#${key.id} is being merged already`);
    this.merging.add(at);
    try {
      const took = await this.write(key, ask.way ? "merging" : "putting in the merge queue", (pull, token) =>
        mergeOnGitHub(pull, ask, token, this.deps.fetch),
      );
      if (took.state === "queued") this.isQueued(at);
      if (took.state === "merging") void this.followMerge(key, ask.head, took.end);
      return took.state;
    } finally {
      if (!this.slow.has(at)) this.merging.delete(at);
      // Merged, it leaves the list; refused for a new push, it gets the new head.
      this.readNow();
    }
  }

  /** Waits for a merge that GitHub is still at, which its row says meanwhile, and says why when it comes to nothing. */
  private async followMerge(key: PullKey, head: string, end: () => Promise<"merged" | "queued">): Promise<void> {
    const at = viewedKey(key);
    this.slow.set(at, head);
    this.tell();
    let isMerged = false;
    const ended = () =>
      end().catch((err: unknown) => {
        isMerged = err instanceof BranchLeft;
        throw err;
      });
    try {
      const state = await this.write(key, "a merge GitHub took long over", ended);
      if (state === "queued") {
        this.slow.delete(at);
        this.isQueued(at);
      }
    } catch (err) {
      if (!isMerged) this.slow.delete(at);
      this.tell();
      this.deps.onMergeFailed(err instanceof Error ? err.message : String(err));
    } finally {
      this.merging.delete(at);
      this.readNow();
    }
  }

  /** The row says so at once, not only after the next read. */
  private isQueued(at: string): void {
    if (!this.read) return;
    const pulls = this.read.pulls.map((p) =>
      p.merging && viewedKey(p) === at
        ? { ...p, merging: { ...p.merging, queue: { state: "in" as const, place: null } } }
        : p,
    );
    this.read = { ...this.read, pulls };
    this.tell();
  }

  /** Sends one thing to your own pull request, and says in the log how it went. */
  private async write<T>(key: PullKey, what: string, send: (pull: InboxPull, token: string) => Promise<T>): Promise<T> {
    this.yours(key);
    return this.ofPull(key, async (pull, token) => {
      const at = `${pull.organization}/${pull.repository} #${pull.id}`;
      const me = await this.stillYou(token);
      try {
        const went = await send({ ...pull, me }, token);
        this.deps.log.info(`github: done ${what} on ${at}`);
        return went;
      } catch (err) {
        const limit = err instanceof Error && err.cause ? err.cause : err;
        if (limit instanceof RateLimited) this.sync.hold(limit.until);
        throw new Error(this.deps.log.error(`${what} on ${at}`, err));
      }
    });
  }

  /**
   * Claude's next step for each reviewer's open thread on your own pull request, read-only. Asked again when the branch
   * moves or a thread gets a comment.
   */
  async suggest(key: PullKey): Promise<ThreadSuggestion[]> {
    if (!this.mayRead(this.yours(key))) throw new Error(NO_READING);
    return this.ofPull(key, async (pull, token) => {
      // Threads you started yourself are notes to the reviewers, as the author view leaves them out.
      const all = await pullThreads(pull, [], token, this.deps.fetch);
      const threads = all.filter(
        (t, i) =>
          t.comments[0]?.authorId !== pull.author.id &&
          (t.status === "active" || (t.status === "comment" && asksYou(pull, t, all.slice(i + 1)))),
      );
      if (threads.length === 0) return [];
      const said = threads.map((t) => [t.id, t.comments.length]);
      const at = JSON.stringify([viewedKey(pull), pull.head, said]);
      const known = this.suggestions.get(at);
      if (known !== undefined) return known;
      const asked = this.reads.nextSteps(pull, askThreads(threads), this.codeOf(pull, null, token));
      this.suggestions.set(at, asked);
      asked.catch(() => this.suggestions.delete(at));
      return asked;
    });
  }

  /** New reviewer comments on your own pull requests, oldest first per pull request. */
  comments(): NewComment[] {
    return this.fresh;
  }

  /** Opening your own pull request sees its comments: Needs you stops listing them. */
  async seen(key: PullKey): Promise<void> {
    this.yours(key);
    const at = commentsKey(key);
    await this.ofPull(key, async (pull, token) => {
      const threads = await pullThreads(pull, [], token, this.deps.fetch);
      await this.changeSeen((seen) => ({ ...seen, [at]: allSeen(pull, threads) }));
    });
    this.setFresh(this.fresh.filter((c) => commentsKey({ ...c, id: c.pull }) !== at));
  }

  private setFresh(fresh: NewComment[]): void {
    const added = addedComments(this.fresh, fresh);
    if (added.length === 0 && fresh.length === this.fresh.length) return;
    this.fresh = fresh;
    this.deps.onComments(added);
  }

  /** Changes the file of seen comments, one change at a time: you can open a pull request while a read goes on. */
  private changeSeen(change: (seen: SeenComments) => SeenComments): Promise<void> {
    const changed = this.seenChanged.then(async () =>
      writeSeenComments(this.commentsFile, change(await readSeenComments(this.commentsFile))),
    );
    // Whoever asked for it hears of a failure; the next change is tried all the same.
    this.seenChanged = changed.catch(() => undefined);
    return changed;
  }

  /**
   * Your own pull requests' threads, read for comments you haven't seen. One whose threads can't be read keeps the
   * comments it had; the seen ones of pull requests no longer open are forgotten.
   */
  private async findNewComments({ pulls, missing }: { pulls: GroupedPull[]; missing: string[] }): Promise<void> {
    const yours = pulls.filter((p) => p.group === "yours");
    const read = new Map<GroupedPull, PullThread[]>();
    for (const pull of yours) {
      const asked = this.sync.unlessHeld(async () => pullThreads(pull, [], await this.deps.token(), this.deps.fetch));
      await asked.then(
        (threads) => read.set(pull, threads),
        (err: unknown) =>
          this.deps.log.warn(
            `github: couldn't read the threads of #${pull.id} for new comments: ${err instanceof Error ? err.message : String(err)}`,
          ),
      );
    }
    const fresh: NewComment[] = [];
    // Compared with what you have seen by now, which can be more than when the threads were read.
    await this.changeSeen((seen) => {
      // One can be gone from the list only because GitHub left a repository out.
      const next: SeenComments = missing.length > 0 ? { ...seen } : {};
      const open = new Set(yours.map(commentsKey));
      if (missing.length > 0) fresh.push(...this.fresh.filter((c) => !open.has(commentsKey({ ...c, id: c.pull }))));
      for (const pull of yours) {
        const key = commentsKey(pull);
        const threads = read.get(pull);
        if (threads) {
          const found = newComments(pull, threads, seen[key]);
          next[key] = found.seen;
          fresh.push(...found.fresh);
        } else {
          if (seen[key]) next[key] = seen[key];
          fresh.push(...this.fresh.filter((c) => commentsKey({ ...c, id: c.pull }) === key));
        }
      }
      return next;
    });
    // Not once you stopped using GitHub, perhaps to go on as someone else.
    if (this.read) this.setFresh(fresh);
  }

  /**
   * Your login, which you can have renamed since the list was read. The CLI can be signed in as someone else since, and a
   * review is theirs who sends it.
   */
  private async stillYou(token: string): Promise<string> {
    const now = await whoAmI(token, this.deps.fetch);
    if (now.id !== this.read?.account.id)
      throw new Error(`The GitHub CLI is signed in as ${now.login} now, not as the one whose pull requests these are`);
    return now.login;
  }

  /** What of the reviews you posted the window may still have as drafts, after a quit or a crash. */
  postedReviews(): Promise<SentReview[]> {
    return this.posting.left();
  }

  /** The window has kept its drafts without what went out. */
  postedPutAway(): Promise<void> {
    return this.posting.putAway();
  }

  /** The files you marked viewed in a pull request, each with the version you saw. */
  viewedFiles(key: PullKey): ViewedFile[] {
    return this.viewed.of(this.pull(key));
  }

  /** You marked files viewed, or not any more; rejects when that couldn't be kept for the next launch. */
  async markViewed(key: PullKey, files: readonly ViewedFile[], on: boolean): Promise<void> {
    const kept = this.viewed.mark(this.pull(key), files, on);
    this.tell();
    try {
      await kept;
    } catch (err) {
      throw new Error(this.deps.log.error("keeping the files you viewed", err));
    }
  }

  /** How far you are through a pull request's files to read; nothing while you marked none or its files aren't known. */
  private viewedOf(pull: GroupedPull): Pick<InboxPull, "viewed"> {
    const marks = new Map(this.viewed.of(pull).map((f) => [f.path, f.blob]));
    const toRead = this.toRead.get(viewedKey(pull));
    if (marks.size === 0 || !toRead || toRead.head !== pull.head) return {};
    // A deleted file's blob is null, which a file without a mark must not match.
    const seen = toRead.files.filter((f) => marks.has(f.path) && marks.get(f.path) === f.blob).length;
    return { viewed: { seen, files: toRead.files.length } };
  }

  /**
   * After each good read: forgets the marks on pull requests that are gone, and reads the files of those you have started
   * on, once per push, so the list's count is right before you open them.
   */
  private async countViewed({ pulls, missing }: { pulls: GroupedPull[]; missing: string[] }): Promise<void> {
    // One can be gone from the list only because GitHub left a repository out.
    if (missing.length === 0) {
      const open = new Set(pulls.map(viewedKey));
      for (const key of this.toRead.keys()) if (!open.has(key)) this.toRead.delete(key);
      await this.viewed.keepOnly((key) => open.has(key));
    }
    for (const pull of pulls) {
      if (this.viewed.of(pull).length === 0 || this.toRead.get(viewedKey(pull))?.head === pull.head) continue;
      await this.diff(pull, null).catch((err: unknown) =>
        this.deps.log.warn(
          `github: couldn't count the files you viewed in #${pull.id}: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  /** A pull request's code for Claude to read. `range` leaves out the files other pushes changed. */
  private codeOf(pull: GroupedPull, range: PushRange | null, token: string): PullCode {
    const { auth, remote } = gitOf(pull, token);
    // Its branch can be in a fork, and GitHub keeps every pull request's commits in the repository it goes to.
    const from = { ...pull, headRef: `refs/pull/${pull.id}/head` };
    return {
      checkout: () => checkoutPull(this.clones, from, auth, remote),
      files: async () => (await this.pushes.diff(pull, range, token)).files,
    };
  }

  private firstRead(pull: GroupedPull, progress: Progress) {
    return this.sync.unlessHeld(async () => {
      const token = await this.deps.token();
      const { auth, remote } = gitOf(pull, token);
      const target = () => fetchTarget(this.clones, pull, auth, remote);
      return this.reads.firstRead(pull, { ...this.codeOf(pull, null, token), target }, progress);
    });
  }

  /** You opened the review of your own pull request: Claude reads it next, unless Settings says no. */
  readYours(key: PullKey): void {
    const pull = this.pull(key);
    if (pull.group !== "yours")
      throw new Error(`#${pull.id} isn't yours: a teammate's pull request is read when it waits on you`);
    if (this.mayRead(pull)) this.firstReads.ask(pull);
  }

  /** You show the review of a teammate's pull request again: Claude's first read of it comes next when it is in line. */
  readNext(key: PullKey): void {
    const pull = this.pull(key);
    if (this.mayRead(pull)) this.firstReads.opened(pull);
  }

  /** You pressed Read again after Claude's first read of the pull request failed: it is read next. */
  readAgain(key: PullKey): void {
    const pull = this.pull(key);
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    this.firstReads.again(pull);
  }

  /** Claude's read of one push against an earlier one: what it changed and whether it answers each open thread. */
  async readPush(key: PullKey, range: PushRange): Promise<PushRead> {
    return (await this.pushRead(key, range)).read;
  }

  private pushRead(key: PullKey, range: PushRange): Promise<ReadPush> {
    const pull = this.pull(key);
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    const at = JSON.stringify([viewedKey(pull), pull.head, range.from, range.to]);
    const known = this.pushReads.get(at);
    if (known !== undefined) return known;
    const read = this.ofPull(key, async (now, token) => {
      const pushes = await this.pushes.list(now, token);
      const last = pushes.at(-1);
      if (last?.id !== range.to)
        throw new Error("Claude reads only the latest push: MoonVane's copy of the branch is at that one");
      const threads = askThreads(await pullThreads(now, pushes, token, this.deps.fetch));
      // The list can be a few minutes behind the push.
      const at = { ...now, head: last.head };
      return this.reads.push(at, range, threads, this.codeOf(at, range, token));
    });
    this.pushReads.set(at, read);
    read.catch(() => this.pushReads.delete(at));
    return read;
  }

  /**
   * A teammate's pull request to review in a session (decision 0050): the folder its worktree has, and what puts its
   * branch there. Null when Settings › Accounts has Claude read no code in its repository, so no session may start.
   */
  review(key: PullKey): PullSession | null {
    const pull = this.pull(key);
    if (pull.group === "yours") throw new Error(`#${pull.id} is yours: only a teammate's is reviewed in a session`);
    if (!this.mayRead(pull)) return null;
    this.firstReads.opened(pull);
    const checkout = () => this.ofPull(key, async (now, token) => this.codeOf(now, null, token).checkout());
    return { pull, cwd: worktreeDir(this.clones, pull), checkout };
  }

  /** Whether a folder holds a teammate's branch, where no session that writes may start. */
  isTeammates(folder: string): boolean {
    return inPullWorktree(this.clones, folder);
  }

  /** The pull request a folder is the worktree of, as `AzureDevOps.reviewedIn` says it. */
  reviewedIn(folder: string): { key: PullKey; pull: InboxPull | null; ended: Ended | null; synced: boolean } | null {
    const key = pullOfWorktree(this.clones, folder);
    return key && { key, pull: this.find(key) ?? null, ended: this.ends.of(key), synced: this.read !== null };
  }

  /** What a review session's Claude is told first: the first read; null until there is one. */
  reviewContext(key: PullKey): string | null {
    const pull = this.find(key);
    return pull?.firstRead?.state === "read" ? firstReadContext(pull, pull.firstRead.read) : null;
  }

  /** Where a pull request's branch is, as of the last good read; null while the list doesn't say. */
  branchOf(key: PullKey): { head: string; syncedAt: string } | null {
    const head = this.find(key)?.head;
    return head && this.read ? { head, syncedAt: this.read.at } : null;
  }

  /** When the pull requests were last read; null before the first read. */
  readAt(): string | null {
    return this.read?.at ?? null;
  }

  /**
   * What a review session should know of its pull request's branch, whose last known commit is `since`: Claude's read of
   * the pushes from there, or for null only that the worktree is at the branch now. The worktree moves first. Null when
   * there is nothing to tell yet: the next read asks again.
   */
  async branchNews(key: PullKey, since: string | null): Promise<BranchNews | null> {
    return this.ofPull(key, async (pull, token) => {
      const { head } = pull;
      const pushes = since === null ? [] : await this.pushes.list(pull, token);
      const last = pushes.at(-1);
      if (!head || (since !== null && last?.head !== head)) return null;
      await this.codeOf(pull, null, token).checkout();
      if (!last) return { head, text: reopenedContext(pull), push: null };
      const from = pushes.findLast((p) => p.head === since)?.id ?? last.id - 1;
      const range = { from, to: last.id };
      const pushed = { range, by: last.author, at: last.created };
      return this.reads.news(pull, head, pushed, () => this.pushRead(key, range));
    });
  }

  /**
   * How a pull request that left the list ended, with its last source commit: null while it is in the list, `unsure`
   * when this read can't say, and the next one is asked.
   */
  async endedOf(
    pull: PullKey & { repository: string },
  ): Promise<{ end: PullEnd; head: string | null } | "unsure" | null> {
    if (!this.read || this.error) return "unsure";
    const { missing } = this.read;
    try {
      const got = this.find(pull)
        ? null
        : await this.sync.unlessHeld(async () => askEnd(pull, await this.deps.token(), this.deps.fetch));
      // Open, whatever was kept of it.
      await this.ends.keep(pull, got === null || got.end === "left" ? null : got.end);
      // It is open, and may be among what this read left out.
      return got !== null && got.end === "left" && missing.length > 0 ? "unsure" : got;
    } catch (err) {
      this.deps.log.error(`asking how pull request #${pull.id} ended`, err);
      return "unsure";
    }
  }

  /**
   * How a review's pull request ended, once a read no longer has it: null while it is in the list, `unsure` when this
   * read can't say, and the next one is asked.
   */
  async endOf(pull: PullKey & { repository: string }): Promise<PullEnd | "unsure" | null> {
    const got = await this.endedOf(pull);
    return typeof got === "object" && got !== null ? got.end : got;
  }

  /** Asks GitHub now whether a pull request was merged or closed, whatever the last read had. */
  async isOver(pull: PullKey & { repository: string }): Promise<boolean> {
    return (await this.whileOn((token) => askEnd(pull, token, this.deps.fetch))).end !== "left";
  }
}
