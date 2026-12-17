// The Azure DevOps feature as main runs it (decision 0027): the sign-in, the sync process's lifetime, the PR inbox and
// the operations on one pull request in it. Main holds one and passes in everything that needs Electron, so nothing
// here imports it and tests pass fakes.

import { join } from "node:path";
import { blobLines, cacheRepo } from "@kladler/core";
import { authHeader, type DevOpsSignIn, type signInFile, whoAmI } from "./account.js";
import { type PushRange, pullDiff } from "./diff.js";
import { type GroupedPull, groupPulls, type PullKey, readSeen, reviewedHead, writeSeen } from "./inbox.js";
import { pullIterations } from "./iterations.js";
import {
  PostError,
  type PostOutcome,
  type PostReply,
  type postOf,
  postReply,
  postReReview,
  postReview,
} from "./post.js";
import type { DevOpsState, DevOpsSyncNote, FirstReadState, Inbox, InboxPull, SyncFailure } from "./protocol.js";
import { bringInFix, checkoutFix, fixState, pushFix } from "./pull-clones.js";
import { DevOpsSync, type SyncChild, type Synced } from "./sync-child.js";
import { pullThreads } from "./threads.js";

/** The kept sign-in: `signInFile` over Electron's `safeStorage` in main. */
type SignInStore = ReturnType<typeof signInFile>;

/** What this needs of main's log. `error` logs and returns the message as the user sees it, with its error id. */
type DevOpsLog = { info(text: string): void; warn(text: string): void; error(context: string, err: unknown): string };

/** The inbox with its pull requests before each gets its first read's state. */
type Held =
  Exclude<Inbox, { state: "synced" }> | (Omit<Extract<Inbox, { state: "synced" }>, "pulls"> & { pulls: GroupedPull[] });

type Change = (inbox: Inbox, synced: boolean) => void;

/** Organizations whose pull requests didn't come at all: what was known of them is kept. */
const unread = (failures: SyncFailure[]) => failures.filter((f) => !f.partial).map((f) => f.organization);

export class AzureDevOps {
  private readonly sync: DevOpsSync;
  /** How the last sync went, for Settings › Accounts; null until the first one ends. */
  private lastSync: DevOpsSyncNote | null = null;
  /** Your Azure DevOps identity, as the sync now running asked with; null once signed out. */
  private me: string | null = null;
  private inbox: Held = { state: "signed-out" };
  private readonly listeners: Change[] = [];
  /** What you voted on and its head then, for the inbox's groups and the push your vote was on. */
  private readonly seenFile: string;
  /** Where Klådler's clones of teammates' repositories and their PR worktrees live (decision 0012). */
  private readonly clones: string;

  constructor(
    private readonly deps: {
      /** The profile folder, where pull-reviews.json, pull-blobs and pull-clones are kept. */
      profile: string;
      signIns: SignInStore;
      forkSync: () => SyncChild;
      fetch: typeof fetch;
      log: DevOpsLog;
      /** Claude's first read of a pull request as main has it: main runs the first reads until plan step AD5. */
      firstRead: (pull: GroupedPull) => FirstReadState | null;
    },
  ) {
    this.seenFile = join(deps.profile, "pull-reviews.json");
    this.clones = join(deps.profile, "pull-clones");
    this.sync = new DevOpsSync(deps.forkSync, () => this.request(), {
      synced: (result) => this.synced(result),
      failed: (error) => {
        this.lastSync = { error };
        deps.log.warn(`azure devops: ${error}`);
        this.set(this.failed(error), false);
      },
    });
  }

  /** Starts the sync when a sign-in is kept; one that can't be read is shown in Settings › Accounts instead. */
  async start(): Promise<void> {
    const signIn = await this.deps.signIns.read().catch(() => null);
    if (!signIn) return;
    this.set({ state: "syncing" }, false);
    this.sync.start();
  }

  /** Stops the sync process for good, as at quit. */
  stop(): void {
    this.sync.stop();
  }

  /** Who the kept sign-in is, asked of Azure DevOps each time, since a token can be revoked or run out meanwhile. */
  async account(): Promise<DevOpsState> {
    let via: DevOpsSignIn["kind"] | null = null;
    try {
      const signIn = await this.deps.signIns.read();
      if (!signIn) return { state: "signed-out" };
      via = signIn.kind;
      const account = await whoAmI(await authHeader(signIn), this.deps.fetch);
      return { state: "signed-in", via, account, sync: this.lastSync };
    } catch (err) {
      this.deps.log.error("reading the Azure DevOps sign-in", err);
      return { state: "error", via, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Signs in and syncs. Kept only once Azure DevOps takes it, so a wrong token never replaces a working sign-in. */
  async signIn(signIn: DevOpsSignIn): Promise<DevOpsState> {
    const account = await whoAmI(await authHeader(signIn), this.deps.fetch);
    await this.deps.signIns.write(signIn);
    this.sync.start();
    this.lastSync = null;
    this.set({ state: "syncing" }, false);
    void this.sync.sync();
    return { state: "signed-in", via: signIn.kind, account, sync: null };
  }

  async signOut(): Promise<void> {
    this.sync.stop();
    this.lastSync = null;
    this.me = null;
    this.set({ state: "signed-out" }, false);
    await this.deps.signIns.clear();
  }

  /** The PR inbox (plan M3, R3), each pull request with its first read as it stands now. */
  state(): Inbox {
    const inbox = this.inbox;
    if (inbox.state !== "synced") return inbox;
    return { ...inbox, pulls: inbox.pulls.map((p) => ({ ...p, firstRead: this.deps.firstRead(p) })) };
  }

  /** `fn` gets the inbox on each change; `synced` says a sync's answer was just grouped into it. */
  onChange(fn: Change): void {
    this.listeners.push(fn);
  }

  /**
   * A pull request the window names, found in the inbox: the window can only ask for one Klådler synced. Public for
   * main's Claude reads and for opening your own pull request until plan steps AD5 and AD6 move them in.
   */
  pull(key: PullKey): InboxPull {
    const inbox = this.state();
    const pull =
      inbox.state === "synced"
        ? inbox.pulls.find(
            (p) => p.organization === key.organization && p.repositoryId === key.repositoryId && p.id === key.id,
          )
        : undefined;
    if (!pull) throw new Error("That pull request isn't in the inbox any more");
    return pull;
  }

  /** The pull request's changed files, or those of the pushes in `range`. */
  async diff(key: PullKey, range: PushRange | null) {
    const pull = this.pull(key);
    return pullDiff(pull, range, await this.auth(), this.deps.fetch, await this.blobs());
  }

  /** A blob's lines, from those a diff kept. */
  async lines(blob: string): Promise<string[]> {
    return blobLines(await this.blobs(), blob);
  }

  async threads(key: PullKey) {
    const pull = this.pull(key);
    return pullThreads(pull, await this.auth(), this.deps.fetch);
  }

  async iterations(key: PullKey) {
    const pull = this.pull(key);
    const auth = await this.auth();
    return pullIterations(pull, reviewedHead(await readSeen(this.seenFile), pull), auth, this.deps.fetch);
  }

  // The one write to Azure DevOps: only the user's Post sends it, for a pull request in the inbox.
  async post(key: PullKey, review: ReturnType<typeof postOf>): Promise<PostOutcome> {
    const pull = this.pull(key);
    const { comments, settles, vote } = review;
    const auth = await this.auth();
    try {
      // Your id in the pull request's organization, which a guest account's profile id isn't.
      await postReview(pull, pull.me, comments, settles, vote, auth, this.deps.fetch);
      this.deps.log.info(
        `azure devops: posted ${comments.length} comments, ${settles.length} thread states and a vote on ${pull.organization} !${pull.id}`,
      );
      return { posted: comments.length, settled: settles.length, error: null, unsure: false };
    } catch (err) {
      if (!(err instanceof PostError)) throw err;
      const error = this.deps.log.error(`posting a review on ${pull.organization} !${pull.id}`, err);
      return { posted: err.posted, settled: err.settled, error, unsure: err.unsure };
    } finally {
      // The vote moves the pull request in the inbox; the next sync shows it.
      void this.sync.sync();
    }
  }

  // A write to Azure DevOps: only your Reply sends it, in a reviewer's thread on your own pull request.
  async reply(key: PullKey, reply: PostReply): Promise<void> {
    const { pull, auth } = await this.yours(key);
    try {
      await postReply(pull, reply, auth, this.deps.fetch);
    } catch (err) {
      throw new Error(
        this.deps.log.error(`replying in thread ${reply.thread} on ${pull.organization} !${pull.id}`, err),
      );
    }
    this.deps.log.info(
      `azure devops: replied in thread ${reply.thread}${reply.resolve ? " and resolved it" : ""} on ${pull.organization} !${pull.id}`,
    );
  }

  // A write to Azure DevOps: only your Post in the re-review sheet sends it. The mentions come from the synced reviewers.
  async reReview(key: PullKey, text: string): Promise<void> {
    const { pull, auth } = await this.yours(key);
    await postReReview(
      pull,
      pull.reviewers.map((r) => r.id),
      text,
      auth,
      this.deps.fetch,
    );
    this.deps.log.info(
      `azure devops: asked ${pull.reviewers.length} reviewers for a new look at ${pull.organization} !${pull.id}`,
    );
  }

  // Only your own pull request: a fix session commits there, and only Push (not this) sends anything back.
  async fix(key: PullKey): Promise<string> {
    const { pull, auth } = await this.yours(key);
    const cwd = await checkoutFix(this.clones, pull, auth);
    this.deps.log.info(`azure devops: fix worktree for ${pull.organization} !${pull.id} in ${cwd}`);
    return cwd;
  }

  async fixState(key: PullKey) {
    const { pull, auth } = await this.yours(key);
    return fixState(this.clones, pull, auth);
  }

  // A write to Azure DevOps: only your Push sends the fix branch, and never forced (decision 0023).
  async push(key: PullKey): Promise<void> {
    const { pull, auth } = await this.yours(key);
    await pushFix(this.clones, pull, auth);
    this.deps.log.info(`azure devops: pushed the fixes to ${pull.source} on ${pull.organization} !${pull.id}`);
    void this.sync.sync();
  }

  async bringIn(key: PullKey): Promise<void> {
    const { pull, auth } = await this.yours(key);
    await bringInFix(this.clones, pull, auth);
  }

  /** Your own pull request in the inbox, and the sign-in for its fix branch's git commands. */
  private async yours(key: PullKey) {
    const pull = this.pull(key);
    if (pull.group !== "yours")
      throw new Error(`!${pull.id} isn't yours: only your own pull requests are worked on here`);
    return { pull, auth: await this.auth() };
  }

  /** The kept sign-in's Authorization header, made afresh each time: a CLI token lasts about an hour. */
  private async auth(): Promise<string> {
    const signIn = await this.deps.signIns.read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    return authHeader(signIn);
  }

  /** Where teammates' pull requests' blobs are kept between reviews (plan M3, R4). */
  private blobs(): Promise<string> {
    return cacheRepo(join(this.deps.profile, "pull-blobs"));
  }

  private set(next: Held, synced: boolean): void {
    this.inbox = next;
    const inbox = this.state();
    for (const fn of this.listeners) fn(inbox, synced);
  }

  /** A failed sync keeps the last good pull requests and says why beside them. */
  private failed(error: string): Held {
    return this.inbox.state === "synced" ? { ...this.inbox, error } : { state: "failed", error };
  }

  /** Each sync's request, asked afresh: a CLI token lasts about an hour, and organizations come and go. */
  private async request() {
    const auth = await this.auth();
    const { id, organizations } = await whoAmI(auth, this.deps.fetch);
    this.me = id;
    return { type: "sync" as const, auth, organizations };
  }

  private synced(result: Synced): void {
    const { log } = this.deps;
    this.lastSync = { at: result.at.toISOString(), pulls: result.pulls.length, failures: result.failures };
    for (const line of result.trace) log.info(`azure devops: ${line}`);
    log.info(`azure devops: ${result.pulls.length} open pull requests`);
    for (const f of result.failures) log.warn(`azure devops: ${f.organization}: ${f.error}`);
    if (!this.me) return;
    // Signed out while this was grouped: the inbox stays signed out.
    const keep = (next: Held) => {
      if (this.sync.running) this.set(next, true);
    };
    this.grouped(result).then(keep, (err: unknown) => keep(this.failed(log.error("grouping the PR inbox", err))));
  }

  private async grouped(result: Synced): Promise<Held> {
    const grouped = groupPulls(result.pulls, await readSeen(this.seenFile), unread(result.failures));
    await writeSeen(this.seenFile, grouped.seen);
    return {
      state: "synced",
      at: result.at.toISOString(),
      pulls: grouped.pulls,
      failures: result.failures,
      error: null,
    };
  }
}
