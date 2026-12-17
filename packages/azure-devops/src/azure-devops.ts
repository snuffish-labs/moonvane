// The Azure DevOps feature as main runs it (decision 0027): the sign-in, the sync process's lifetime and the PR inbox.
// Main holds one and passes in everything that needs Electron, so nothing here imports it and tests pass fakes.

import { join } from "node:path";
import { authHeader, type DevOpsSignIn, type signInFile, whoAmI } from "./account.js";
import { type GroupedPull, groupPulls, readSeen, writeSeen } from "./inbox.js";
import type { DevOpsState, DevOpsSyncNote, FirstReadState, Inbox, SyncFailure } from "./protocol.js";
import { DevOpsSync, type SyncChild, type Synced } from "./sync-child.js";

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

  constructor(
    private readonly deps: {
      /** The profile folder, where pull-reviews.json is kept. */
      profile: string;
      signIns: SignInStore;
      forkSync: () => SyncChild;
      fetch: typeof fetch;
      log: DevOpsLog;
      /** Claude's first read of a pull request as main has it: main runs the first reads until plan step AD5. */
      firstRead: (pull: GroupedPull) => FirstReadState | null;
    },
  ) {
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

  /** Syncs now, unless one is on its way. */
  syncNow(): void {
    void this.sync.sync();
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
    const signIn = await this.deps.signIns.read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    const auth = await authHeader(signIn);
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
    const file = join(this.deps.profile, "pull-reviews.json");
    const grouped = groupPulls(result.pulls, await readSeen(file), unread(result.failures));
    await writeSeen(file, grouped.seen);
    return {
      state: "synced",
      at: result.at.toISOString(),
      pulls: grouped.pulls,
      failures: result.failures,
      error: null,
    };
  }
}
