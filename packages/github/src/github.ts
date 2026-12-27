// GitHub in MoonVane (plan GH2, decision 2054): whether it may use the CLI's sign-in, the sync process, and what was read
// from the repositories you track. No Electron import: main passes the fork in.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { blobBase64, blobLines, type FileDiff, withGenerated } from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import {
  type DefinitionAsk,
  findDefinitions,
  type GroupedPull,
  type PullKey,
  type ViewedFile,
  ViewedFiles,
  viewedKey,
  worktreeDir,
} from "@moonvane/pulls";
import type { Definitions, InboxPull, PullIteration, PullThread, PushRange } from "@moonvane/pulls/protocol";
import { whoAmI } from "./account.js";
import type { GitHubAccount, GitHubState, Repositories } from "./protocol.js";
import { PullPushes } from "./pushes.js";
import { readRepositories } from "./repositories.js";
import { GitHubSync, type SyncChild } from "./sync-child.js";
import { pullThreads } from "./threads.js";

/** What this needs of main's log. `error` logs and returns the message as the user sees it, with its error id. */
type GitHubLog = { info(text: string): void; warn(text: string): void; error(context: string, err: unknown): string };

export class GitHub {
  private readonly sync: GitHubSync;
  private on = false;
  private read: {
    account: GitHubAccount;
    at: string;
    tracked: string[];
    pulls: GroupedPull[];
    missing: string[];
  } | null = null;
  private error: string | null = null;
  /** MoonVane's clones of the repositories, apart from Azure DevOps', whose sync removes the worktrees it doesn't know. */
  private readonly clones: string;
  private readonly pushes: PullPushes;
  private readonly viewed: ViewedFiles;
  /** The files to read in a pull request at a head, by `viewedKey`, as its last whole diff had them. */
  private readonly toRead = new Map<string, { head: string | null; files: ViewedFile[] }>();
  /** The clone that has each file version a diff named. */
  private readonly blobs = new Map<string, string>();
  /** The search for a definition running now or last. */
  private search: AbortController | null = null;

  constructor(
    private readonly deps: {
      /** The profile folder, whose `github` folder has the clones and pull-viewed.json. */
      profile: string;
      /** Whether MoonVane uses the CLI's sign-in, and the repositories you track, by id, as they are now. */
      settings: () => { gitHub: boolean; tracked: Record<string, string> };
      /** The CLI's token, asked for each time and never kept. */
      token: () => Promise<string>;
      forkSync: () => SyncChild;
      fetch: typeof fetch;
      onChange: (state: GitHubState) => void;
      log: GitHubLog;
    },
  ) {
    const folder = join(deps.profile, "github");
    this.clones = join(folder, "pull-clones");
    this.pushes = new PullPushes(this.clones, deps.fetch);
    this.viewed = new ViewedFiles(join(folder, "pull-viewed.json"));
    this.sync = new GitHubSync(
      deps.forkSync,
      async () => ({ token: await deps.token(), tracked: deps.settings().tracked }),
      {
        read: (read) => {
          this.read = { ...read, at: new Date().toISOString() };
          this.error = null;
          this.tell();
          this.countViewed(read).catch((err: unknown) =>
            deps.log.error("forgetting the files you viewed in closed pull requests on GitHub", err),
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
    await this.viewed.load().catch((err: unknown) => this.deps.log.error("reading github/pull-viewed.json", err));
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
    }
    this.tell();
  }

  /** Reads again now, unless GitHub said to wait. */
  readNow(): void {
    if (this.on) void this.sync.sync();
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
    if (!this.read) return { state: "on", read: null, error: this.error };
    const { account, at, missing } = this.read;
    // What you stopped tracking is gone at once, not at the next read.
    const { tracked } = this.deps.settings();
    const pulls = Object.fromEntries(this.read.tracked.filter((id) => id in tracked).map((id) => [id, 0]));
    const open = this.read.pulls.filter((p) => p.repositoryId in tracked).map((p) => this.inInbox(p));
    for (const { repositoryId: id } of open) pulls[id] = (pulls[id] ?? 0) + 1;
    return { state: "on", read: { account, at, pulls, open, missing }, error: this.error };
  }

  private tell(): void {
    this.deps.onChange(this.state());
  }

  /** As the list has it. Claude reads none of GitHub's yet. */
  private inInbox(pull: GroupedPull): InboxPull {
    return {
      ...pull,
      firstRead: null,
      toWorkThrough: pull.group === "yours" && !("error" in pull.comments) ? pull.comments.open : null,
      ...this.viewedOf(pull),
    };
  }

  private find(key: PullKey): InboxPull | undefined {
    const state = this.state();
    const open = state.state === "on" ? state.read?.open : undefined;
    return open?.find((p) => viewedKey(p) === viewedKey(key));
  }

  /** Whether a pull request is one of those read here. */
  has(key: PullKey): boolean {
    return this.find(key) !== undefined;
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
}
