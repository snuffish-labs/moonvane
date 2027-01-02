// Checks whether the server itself needs you (disk nearly full, provider signed out, or started again by itself)
// so paired phones show a row on top of Needs you and hear of it (plan SV10, Direction D).

import { execFile } from "node:child_process";
import { existsSync, readdirSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { isProviderId, type ProviderId } from "@moonvane/core/protocol";
import type { Account } from "@moonvane/core/server-control";
import type { PhoneNotice } from "../main/phone/phone-list.js";

/** Free space under which the disk counts as nearly full, matching `check` in look-after.ts. */
export const DISK_LOW_BYTES = 5e9;
/** How often the server checks disk space, provider sign-ins and unexpected restarts. */
export const ALERT_CHECK_MS = 5 * 60_000;
/** Timeout for measuring ended worktrees so a large disk never stalls the check. */
const DU_MS = 10_000;

const PROVIDER_NAME: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity" };
const PROVIDERS: readonly ProviderId[] = ["claude", "antigravity"];

export type DiskReading = { free: number; total: number };

export type AlertSources = {
  disk: () => DiskReading;
  endedWorktrees: (activeFolders: readonly string[]) => Promise<number>;
  claude: () => Promise<Account>;
  antigravity?: () => Promise<Account>;
  defaultProvider?: () => ProviderId;
  activeProviders?: () => readonly ProviderId[];
  restarts: () => Promise<number>;
};

type KeptDisk = { since: number; notified: boolean; dismissedFree?: number };
type KeptAuth = {
  since: number;
  notified: boolean;
  out: ProviderId[];
  dismissedOut: ProviderId[];
};
type KeptRestart = { since: number; count: number; notified: boolean; dismissedCount: number };
type KeptAlerts = { disk?: KeptDisk; auth?: KeptAuth; seenIn?: ProviderId[]; restart?: KeptRestart };

type AuthSnapshot = {
  installed: Record<ProviderId, boolean>;
  signedIn: Record<ProviderId, boolean>;
  defaultProvider: ProviderId;
  activeProviders: readonly ProviderId[];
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

const isProviderList = (v: unknown): v is ProviderId[] => Array.isArray(v) && v.every((one) => isProviderId(one));

const isAuth = (v: unknown): v is KeptAuth =>
  isObject(v) &&
  typeof v.since === "number" &&
  typeof v.notified === "boolean" &&
  isProviderList(v.out) &&
  isProviderList(v.dismissedOut);

const isLegacyClaude = (v: unknown): v is { since: number; notified: boolean; dismissed?: boolean } =>
  isObject(v) &&
  typeof v.since === "number" &&
  typeof v.notified === "boolean" &&
  (v.dismissed === undefined || typeof v.dismissed === "boolean");

const isRestart = (v: unknown): v is KeptRestart =>
  isObject(v) &&
  typeof v.since === "number" &&
  typeof v.count === "number" &&
  typeof v.notified === "boolean" &&
  typeof v.dismissedCount === "number";

function keptOf(raw: unknown): KeptAlerts {
  if (!isObject(raw)) return {};
  const auth = isAuth(raw.auth)
    ? raw.auth
    : isLegacyClaude(raw.claude)
      ? {
          since: raw.claude.since,
          notified: raw.claude.notified,
          out: ["claude"] as ProviderId[],
          dismissedOut: raw.claude.dismissed ? (["claude"] as ProviderId[]) : [],
        }
      : undefined;
  return {
    ...(isDisk(raw.disk) && { disk: raw.disk }),
    ...(auth && { auth }),
    ...(isProviderList(raw.seenIn) && { seenIn: raw.seenIn }),
    ...(isRestart(raw.restart) && { restart: raw.restart }),
  };
}

function singleProviderNotice(server: string, only: ProviderId, since: number, snap: AuthSnapshot): PhoneNotice {
  const other: ProviderId = only === "claude" ? "antigravity" : "claude";
  const name = PROVIDER_NAME[only];
  if (!snap.installed.claude || !snap.installed.antigravity) {
    return {
      id: "server-auth",
      name: server,
      title: `${name} is signed out`,
      lines: [
        `Your sessions wait until ${name} is signed in again.`,
        "Sign in from MoonVane, under Settings › Your server › Providers. This goes away by itself once it is signed in.",
      ],
      at: since,
    };
  }
  const waiting = snap.activeProviders.filter((p) => p === only).length;
  const details = [
    ...(snap.defaultProvider === only ? ["default provider"] : []),
    ...(waiting > 0 ? [`${waiting} ${waiting === 1 ? "session" : "sessions"} waiting`] : []),
  ];
  const paren = details.length > 0 ? ` (${details.join(", ")})` : "";
  const otherNote = snap.signedIn[other] ? ` ${PROVIDER_NAME[other]} is still signed in.` : "";
  return {
    id: "server-auth",
    name: server,
    title: `${name} is signed out`,
    meta: "1 of 2 providers",
    lines: [
      `${name} is signed out${paren}.${otherNote}`,
      "Sign in from MoonVane, under Settings › Your server › Providers. This goes away once active providers are signed in.",
    ],
    at: since,
  };
}

function authNoticeOf(server: string, auth: KeptAuth, snap: AuthSnapshot): PhoneNotice | null {
  const activeOut = auth.out.filter((p) => !auth.dismissedOut.includes(p));
  if (activeOut.length === 0) return null;
  if (activeOut.length === 1) return singleProviderNotice(server, activeOut[0] as ProviderId, auth.since, snap);
  return {
    id: "server-auth",
    name: server,
    title: "2 providers signed out",
    meta: "Claude and Antigravity",
    lines: [
      "Your sessions wait until at least one provider is signed in again.",
      "Sign in from MoonVane, under Settings › Your server › Providers. This goes away once active providers are signed in.",
    ],
    at: auth.since,
  };
}

function isProviderOut(
  provider: ProviderId,
  account: Account | null,
  ctx: {
    defaultProvider: ProviderId;
    activeProviders: readonly ProviderId[];
    seenIn: Set<ProviderId>;
    prevOut: ReadonlySet<ProviderId>;
  },
): boolean {
  if (account === null || account.state === "failed") return ctx.prevOut.has(provider);
  if (account.state === "in") {
    ctx.seenIn.add(provider);
    return false;
  }
  if (account.state === "missing") return false;
  return provider === ctx.defaultProvider || ctx.activeProviders.includes(provider) || ctx.seenIn.has(provider);
}

function nextAuthSnapshot(
  prev: AuthSnapshot,
  accounts: Record<ProviderId, Account | null>,
  defaultProvider: ProviderId,
  activeProviders: readonly ProviderId[],
): AuthSnapshot {
  return {
    installed: {
      claude: accounts.claude ? accounts.claude.state !== "missing" : prev.installed.claude,
      antigravity: accounts.antigravity ? accounts.antigravity.state !== "missing" : prev.installed.antigravity,
    },
    signedIn: {
      claude: accounts.claude ? accounts.claude.state === "in" : prev.signedIn.claude,
      antigravity: accounts.antigravity ? accounts.antigravity.state === "in" : prev.signedIn.antigravity,
    },
    defaultProvider,
    activeProviders,
  };
}

export class ServerAlertWatcher {
  private kept: KeptAlerts = {};
  private lastDisk: { reading: DiskReading; endedBytes: number } | null = null;
  private lastAuth: AuthSnapshot = {
    installed: { claude: true, antigravity: false },
    signedIn: { claude: false, antigravity: false },
    defaultProvider: "claude",
    activeProviders: [],
  };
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
    const { disk, auth, restart } = this.kept;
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
    if (auth) {
      const authNotice = authNoticeOf(server, auth, this.lastAuth);
      if (authNotice) out.push(authNotice);
    }
    if (restart && restart.count > restart.dismissedCount) {
      out.push({
        id: "server-restart",
        name: server,
        title: "Started again by itself",
        ...(restart.count > 1 && { meta: `restarted ${restart.count}×` }),
        lines: [
          "MoonVane stopped on its own and systemd started it again. Your sessions went on, though what they were doing at that moment was cut short.",
          "Read the logs in MoonVane, under Settings › Your server, to see why.",
        ],
        at: restart.since,
      });
    }
    return out;
  }

  /** Checks all three conditions once, persists any changes, and reports newly opened notices to push. */
  async check(server: string, activeFolders: readonly string[]): Promise<{ changed: boolean; opened: PhoneNotice[] }> {
    while (this.running !== null) await this.running;
    let result: { changed: boolean; opened: PhoneNotice[] } = { changed: false, opened: [] };
    this.running = (async () => {
      result = await this.checkOnce(server, activeFolders);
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
    if ((id === "server-auth" || id === "server-claude") && this.kept.auth) {
      const active = this.kept.auth.out.filter((p) => !this.kept.auth?.dismissedOut.includes(p));
      if (active.length > 0) {
        this.kept.auth = { ...this.kept.auth, dismissedOut: [...this.kept.auth.out] };
        this.save();
        return null;
      }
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

  private async checkOnce(
    server: string,
    activeFolders: readonly string[],
  ): Promise<{ changed: boolean; opened: PhoneNotice[] }> {
    const before = JSON.stringify(this.kept);
    const now = Date.now();
    await this.checkDisk(now, activeFolders);
    const [claude, antigravity, restartCount] = await Promise.all([
      this.sources.claude().catch((err: unknown) => {
        this.onError("can't check whether Claude is signed in", err);
        return null;
      }),
      this.sources.antigravity
        ? this.sources.antigravity().catch((err: unknown) => {
            this.onError("can't check whether Antigravity is signed in", err);
            return null;
          })
        : Promise.resolve<Account>({ state: "missing" }),
      this.sources.restarts().catch((err: unknown) => {
        this.onError("can't check whether the server restarted", err);
        return null;
      }),
    ]);
    this.applyAuth({ claude, antigravity }, now);
    if (restartCount !== null) this.applyRestarts(restartCount, now);

    const active = this.notices(server);
    const opened: PhoneNotice[] = [];
    for (const notice of active) {
      if (notice.id === "server-disk" && this.kept.disk && !this.kept.disk.notified) {
        this.kept.disk.notified = true;
        opened.push(notice);
      } else if (notice.id === "server-auth" && this.kept.auth && !this.kept.auth.notified) {
        this.kept.auth.notified = true;
        opened.push(notice);
      } else if (notice.id === "server-restart" && this.kept.restart && !this.kept.restart.notified) {
        this.kept.restart.notified = true;
        opened.push(notice);
      }
    }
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

  private applyAuth(accounts: Record<ProviderId, Account | null>, now: number): void {
    const defaultProvider = this.sources.defaultProvider?.() ?? "claude";
    const activeProviders = this.sources.activeProviders?.() ?? [];
    const seenIn = new Set<ProviderId>(this.kept.seenIn ?? []);
    const prevOut = new Set<ProviderId>(this.kept.auth?.out ?? []);
    const nextOut = PROVIDERS.filter((provider) =>
      isProviderOut(provider, accounts[provider], { defaultProvider, activeProviders, seenIn, prevOut }),
    );
    if (seenIn.size > 0) this.kept.seenIn = [...seenIn];
    this.lastAuth = nextAuthSnapshot(this.lastAuth, accounts, defaultProvider, activeProviders);
    this.updateKeptAuth(nextOut, now);
  }

  private updateKeptAuth(nextOut: ProviderId[], now: number): void {
    if (nextOut.length === 0) {
      delete this.kept.auth;
      return;
    }
    const prev = this.kept.auth;
    if (!prev) {
      this.kept.auth = { since: now, notified: false, out: nextOut, dismissedOut: [] };
      return;
    }
    const newlyOut = nextOut.some((p) => !prev.out.includes(p));
    // When another provider expires while one was put away, wake the combined card for all signed-out providers.
    const dismissedOut = newlyOut ? [] : prev.dismissedOut.filter((p) => nextOut.includes(p));
    this.kept.auth = {
      since: newlyOut ? now : prev.since,
      notified: newlyOut ? false : prev.notified,
      out: nextOut,
      dismissedOut,
    };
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
