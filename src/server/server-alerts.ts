// Checks whether the server itself needs you (disk nearly full, a signed-in AI provider dropped out, or started again
// by itself) so paired phones show a row on top of Needs you and hear of it (plan SV10, Direction A).

import { execFile } from "node:child_process";
import { existsSync, readdirSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { PROVIDER_IDS, type ProviderId } from "@moonvane/core/protocol";
import type { Account } from "@moonvane/core/server-control";
import type { PhoneNotice } from "../main/phone/phone-list.js";

/** Free space under which the disk counts as nearly full, matching `check` in look-after.ts. */
export const DISK_LOW_BYTES = 5e9;
/** How often the server checks disk space, provider sign-ins and unexpected restarts. */
export const ALERT_CHECK_MS = 5 * 60_000;
/** Timeout for measuring ended worktrees so a large disk never stalls the check. */
const DU_MS = 10_000;

const PROVIDER_NAME: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity" };
const providerNoticeId = (id: ProviderId) => `server-provider-${id}`;
const providerFromNoticeId = (id: string): ProviderId | null =>
  PROVIDER_IDS.find((provider) => providerNoticeId(provider) === id) ?? null;

export type DiskReading = { free: number; total: number };

export type AlertSources = {
  disk: () => DiskReading;
  endedWorktrees: (activeFolders: readonly string[]) => Promise<number>;
  providers: () => Promise<Partial<Record<ProviderId, Account>>>;
  restarts: () => Promise<number>;
};

type KeptDisk = { since: number; notified: boolean; dismissedFree?: number };
type KeptProviderOut = { since: number; notified: boolean; dismissed?: boolean };
type KeptProvider = { seenIn?: boolean; out?: KeptProviderOut };
type KeptRestart = { since: number; count: number; notified: boolean; dismissedCount: number };
type KeptAlerts = {
  disk?: KeptDisk;
  providers?: Partial<Record<ProviderId, KeptProvider>>;
  restart?: KeptRestart;
};

const GONE = "This is no longer waiting.";

export function diskAt(folder: string): DiskReading {
  const { bavail, blocks, bsize } = statfsSync(folder);
  return { free: bavail * bsize, total: blocks * bsize };
}

/** Bytes used by worktrees of sessions that are no longer running. */
export async function endedWorktreesIn(state: string, activeFolders: readonly string[]): Promise<number> {
  const dir = join(state, "sessions", "worktrees");
  if (!existsSync(dir)) return 0;
  const active = new Set(activeFolders);
  const ended = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => join(dir, name))
    .filter((folder) => !active.has(folder));
  if (ended.length === 0) return 0;
  const { stdout } = await promisify(execFile)("du", ["-sk", "--", ...ended], { timeout: DU_MS });
  let kb = 0;
  for (const line of stdout.split("\n")) {
    const size = Number.parseInt(line, 10);
    if (Number.isFinite(size) && size > 0) kb += size;
  }
  return kb * 1024;
}

const isDisk = (v: unknown): v is KeptDisk =>
  isObject(v) &&
  typeof v.since === "number" &&
  typeof v.notified === "boolean" &&
  (v.dismissedFree === undefined || typeof v.dismissedFree === "number");

const isProviderOut = (v: unknown): v is KeptProviderOut =>
  isObject(v) &&
  typeof v.since === "number" &&
  typeof v.notified === "boolean" &&
  (v.dismissed === undefined || typeof v.dismissed === "boolean");

const isKeptProvider = (v: unknown): v is KeptProvider =>
  isObject(v) &&
  (v.seenIn === undefined || typeof v.seenIn === "boolean") &&
  (v.out === undefined || isProviderOut(v.out));

const isRestart = (v: unknown): v is KeptRestart =>
  isObject(v) &&
  typeof v.since === "number" &&
  typeof v.count === "number" &&
  typeof v.notified === "boolean" &&
  typeof v.dismissedCount === "number";

function providersOf(raw: Record<string, unknown>): Partial<Record<ProviderId, KeptProvider>> | undefined {
  if (isObject(raw.providers)) {
    const out: Partial<Record<ProviderId, KeptProvider>> = {};
    for (const id of PROVIDER_IDS) {
      const entry = raw.providers[id];
      if (isKeptProvider(entry)) out[id] = entry;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  // Keep any active or dismissed Claude alert written before multi-provider tracking.
  return isProviderOut(raw.claude) ? { claude: { seenIn: true, out: raw.claude } } : undefined;
}

function keptOf(raw: unknown): KeptAlerts {
  if (!isObject(raw)) return {};
  const providers = providersOf(raw);
  return {
    ...(isDisk(raw.disk) && { disk: raw.disk }),
    ...(providers && { providers }),
    ...(isRestart(raw.restart) && { restart: raw.restart }),
  };
}

function providerNotice(
  id: ProviderId,
  out: KeptProviderOut,
  server: string,
  waiting: number,
  healthyOthers: readonly string[],
): PhoneNotice {
  const name = PROVIDER_NAME[id];
  const keepGoing =
    healthyOthers.length > 0 ? ` ${healthyOthers.join(" and ")} sessions on ${server} keep running.` : "";
  const meta = waiting > 0 ? `${waiting} ${name} ${waiting === 1 ? "session" : "sessions"} waiting` : undefined;
  return {
    id: providerNoticeId(id),
    name: server,
    title: `${name} is signed out`,
    ...(meta && { meta }),
    lines: [
      `Your ${name} sessions wait until ${name} is signed in again.${keepGoing}`,
      "Sign in from MoonVane, under Settings › Your server. This goes away by itself once it is signed in.",
    ],
    at: out.since,
  };
}

export class ServerAlertWatcher {
  private kept: KeptAlerts = {};
  private lastDisk: { reading: DiskReading; endedBytes: number } | null = null;
  private lastAccounts: Partial<Record<ProviderId, Account>> = {};
  private lastCounts: Partial<Record<ProviderId, number>> = {};
  private lastShown = "";
  private running: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly sources: AlertSources,
    private readonly onError: (what: string, err: unknown) => void,
  ) {}

  async load(): Promise<void> {
    const raw = await readJsonFile(this.file);
    if (raw !== undefined) this.kept = keptOf(raw);
  }

  /** Active notices for the phone's Needs you list, in fixed order. */
  notices(server: string): PhoneNotice[] {
    const out: PhoneNotice[] = [];
    const { disk, providers, restart } = this.kept;
    if (disk && disk.dismissedFree === undefined && this.lastDisk) {
      const { reading, endedBytes } = this.lastDisk;
      const freeGb = Math.floor(reading.free / 1e9);
      const totalGb = Math.round(reading.total / 1e9);
      const endedGb = Math.round(endedBytes / 1e9);
      const ended = endedGb >= 1 ? ` ${endedGb} GB is in the worktrees of sessions that have ended.` : "";
      out.push({
        id: "server-disk",
        name: server,
        title: "The disk is nearly full",
        meta: `${freeGb} GB free of ${totalGb}`,
        lines: [
          `Sessions stop when there is no room left to write.${ended}`,
          "Delete what you don't need in MoonVane, under Settings › Your server. This goes away by itself once there is room.",
        ],
        at: disk.since,
      });
    }
    for (const id of PROVIDER_IDS) {
      const state = providers?.[id]?.out;
      if (!state || state.dismissed) continue;
      const healthyOthers = PROVIDER_IDS.filter(
        (other) => other !== id && this.lastAccounts[other]?.state === "in",
      ).map((other) => PROVIDER_NAME[other]);
      out.push(providerNotice(id, state, server, this.lastCounts[id] ?? 0, healthyOthers));
    }
    if (restart && restart.count > restart.dismissedCount) {
      out.push({
        id: "server-restart",
        name: server,
        title: "Started again by itself",
        ...(restart.count > 1 && { meta: `restarted ${restart.count}×` }),
        lines: [
          "MoonVane stopped on its own and systemd started it again. Your sessions went on, though any turn in progress at that moment was cut short.",
          "Read the logs in MoonVane, under Settings › Your server, to see why.",
        ],
        at: restart.since,
      });
    }
    return out;
  }

  /** Checks all conditions once, persists any changes, and reports newly opened notices to push. */
  async check(
    server: string,
    activeFolders: readonly string[],
    providerSessions: Partial<Record<ProviderId, number>> = {},
  ): Promise<{ changed: boolean; opened: PhoneNotice[] }> {
    while (this.running !== null) await this.running;
    let result: { changed: boolean; opened: PhoneNotice[] } = { changed: false, opened: [] };
    this.running = (async () => {
      result = await this.checkOnce(server, activeFolders, providerSessions);
    })();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
    return result;
  }

  /** Puts away an active server notice. Returns null on success, or why it couldn't. */
  dismiss(id: string): string | null {
    if (id === "server-disk" && this.kept.disk && this.kept.disk.dismissedFree === undefined && this.lastDisk) {
      this.kept.disk = { ...this.kept.disk, dismissedFree: this.lastDisk.reading.free };
      this.save();
      return null;
    }
    const provider = providerFromNoticeId(id);
    const entry = provider ? this.kept.providers?.[provider] : undefined;
    if (provider && entry?.out && !entry.out.dismissed) {
      this.kept.providers = {
        ...this.kept.providers,
        [provider]: { ...entry, out: { ...entry.out, dismissed: true } },
      };
      this.save();
      return null;
    }
    if (id === "server-restart" && this.kept.restart && this.kept.restart.count > this.kept.restart.dismissedCount) {
      this.kept.restart = { ...this.kept.restart, dismissedCount: this.kept.restart.count };
      this.save();
      return null;
    }
    return GONE;
  }

  /** Waits until any queued write to the alert file has finished. */
  flush(): Promise<void> {
    return this.saving;
  }

  private markNotified(notice: PhoneNotice): boolean {
    if (notice.id === "server-disk" && this.kept.disk && !this.kept.disk.notified) {
      this.kept.disk.notified = true;
      return true;
    }
    const provider = providerFromNoticeId(notice.id);
    const out = provider ? this.kept.providers?.[provider]?.out : undefined;
    if (out && !out.notified) {
      out.notified = true;
      return true;
    }
    if (notice.id === "server-restart" && this.kept.restart && !this.kept.restart.notified) {
      this.kept.restart.notified = true;
      return true;
    }
    return false;
  }

  private async checkOnce(
    server: string,
    activeFolders: readonly string[],
    providerSessions: Partial<Record<ProviderId, number>>,
  ): Promise<{ changed: boolean; opened: PhoneNotice[] }> {
    const before = JSON.stringify(this.kept);
    const now = Date.now();
    this.lastCounts = { ...providerSessions };
    await this.checkDisk(now, activeFolders);
    const [providers, restartCount] = await Promise.all([
      this.sources.providers().catch((err: unknown) => {
        this.onError("can't check whether AI providers are signed in", err);
        return null;
      }),
      this.sources.restarts().catch((err: unknown) => {
        this.onError("can't check whether the server restarted", err);
        return null;
      }),
    ]);
    if (providers) this.applyProviders(providers, providerSessions, now);
    if (restartCount !== null) this.applyRestarts(restartCount, now);

    const active = this.notices(server);
    const opened = active.filter((notice) => this.markNotified(notice));
    if (JSON.stringify(this.kept) !== before) {
      this.save();
      await this.saving;
    }
    const shown = JSON.stringify(active);
    const changed = shown !== this.lastShown;
    this.lastShown = shown;
    return { changed, opened };
  }

  private async checkDisk(now: number, activeFolders: readonly string[]): Promise<void> {
    let reading: DiskReading;
    try {
      reading = this.sources.disk();
    } catch (err) {
      this.onError("can't read how much room is left on the disk", err);
      return;
    }
    if (reading.free >= DISK_LOW_BYTES) {
      delete this.kept.disk;
      this.lastDisk = null;
      return;
    }
    const prev = this.kept.disk;
    if (!prev) {
      this.kept.disk = { since: now, notified: false };
    } else if (prev.dismissedFree !== undefined && prev.dismissedFree > 0 && reading.free <= prev.dismissedFree / 2) {
      // Half or less of the free room left since it was put away: wake the user again.
      this.kept.disk = { since: now, notified: false };
    }
    const endedBytes =
      this.kept.disk?.dismissedFree === undefined
        ? await this.sources.endedWorktrees(activeFolders).catch((err: unknown) => {
            this.onError("can't measure ended worktrees", err);
            return 0;
          })
        : 0;
    this.lastDisk = { reading, endedBytes };
  }

  private applyProviders(
    accounts: Partial<Record<ProviderId, Account>>,
    counts: Partial<Record<ProviderId, number>>,
    now: number,
  ): void {
    this.lastAccounts = { ...accounts };
    const next: Partial<Record<ProviderId, KeptProvider>> = { ...this.kept.providers };
    for (const id of PROVIDER_IDS) {
      const account = accounts[id];
      if (!account) continue;
      const prev = next[id];
      if (account.state === "in") {
        next[id] = { seenIn: true };
      } else if (account.state === "out" && !prev?.out && (prev?.seenIn || (counts[id] ?? 0) > 0)) {
        next[id] = { seenIn: true, out: { since: now, notified: false } };
      }
    }
    if (Object.keys(next).length > 0) this.kept.providers = next;
  }

  private applyRestarts(count: number, now: number): void {
    if (count <= 0) {
      delete this.kept.restart;
      return;
    }
    const dismissedCount = this.kept.restart?.dismissedCount ?? 0;
    if (count <= dismissedCount) return;
    if (!this.kept.restart || this.kept.restart.count !== count) {
      this.kept.restart = { since: now, count, notified: false, dismissedCount };
    }
  }

  private save(): void {
    const snapshot = structuredClone(this.kept);
    this.saving = this.saving
      .then(() => writeJsonAtomic(this.file, snapshot, 0o600))
      .catch((err: unknown) => this.onError("can't keep which alerts were put away", err));
  }
}
