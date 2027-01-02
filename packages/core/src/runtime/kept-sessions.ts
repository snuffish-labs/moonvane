// The sessions a host on a server runs, in a file: with a restart of the server it goes on with them.

import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { trustFingerprint, worktreeFingerprint } from "../claude-code/folder-settings.js";
import { sessionCwd } from "../conversation/cwd.js";
import { isObject } from "../json-file.js";
import {
  type HostMsg,
  isProviderId,
  type PoolMainMsg,
  type ProviderId,
  poolMainMsgOf,
  trustedMsgOf,
  worktreesOf,
} from "../protocol.js";
import { antigravityTrustFingerprint } from "../providers/antigravity/folder-settings.js";
import { antigravityHistorySession } from "../providers/antigravity/history.js";
import { alertsIn, limitsIn, type ServerAlerts, type ServerLimits } from "./server-limits.js";

export type Spawn = Extract<PoolMainMsg, { type: "spawn" }>;
/** `first`: what it is to do, until Claude Code has a conversation that holds it. `stops`: it ends once its turn does. */
export type Kept = Spawn & { first?: string; stops?: true };

/** What picks where a session starts from. One that is started again resumes instead, on the model it has by then. */
const STARTS = ["--resume", "--fork", "--title", "--model"];

/** What was said of the folder the session was started in, which holds for no other. */
const OF_FOLDER = ["--worktree-of", "--trust-for", "--trusted-before"];

/** `args` without `flags`, each of which has a value: in the same word or the next. */
function without(args: readonly string[], flags: readonly string[]): string[] {
  const left: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (flags.includes(arg)) i += 1;
    else if (!flags.some((flag) => arg.startsWith(`${flag}=`))) left.push(arg);
  }
  return left;
}

const replaced = (args: readonly string[], flag: string, value: string | null): string[] => [
  ...without(args, [flag]),
  ...(value === null ? [] : [flag, value]),
];

/** The trust you gave in a session holds for its next start, until its settings change and it asks again. */
function trustAfter(args: string[], cwd: string, msg: HostMsg): string[] {
  if (msg.type === "card" && msg.card.kind === "trust") return without(args, ["--trusted-before"]);
  const own = msg.type === "trust" ? (msg.remember === false ? msg : msg.own) : undefined;
  return own?.cwd === cwd ? replaced(args, "--trusted-before", own.fingerprint) : args;
}

/** How the session that `args` started in `cwd` is started again, once it has said `msg`. */
export function argsAfter(args: string[], cwd: string, msg: HostMsg): string[] {
  if (msg.type === "session")
    return msg.id === null ? without(args, ["--resume", "--fork"]) : [...without(args, STARTS), "--resume", msg.id];
  if (msg.type === "mode") return replaced(args, "--permission-mode", msg.mode);
  if (msg.type === "effort") return replaced(args, "--effort", msg.effort);
  // In one word, since Claude named the surface.
  if (msg.type === "template-draft") return [...without(args, ["--draft-surface"]), `--draft-surface=${msg.surface}`];
  return trustAfter(args, cwd, msg);
}

/** The repository that MoonVane made the session's folder a worktree of. */
const repositoryOf = (args: readonly string[]) => args[args.indexOf("--worktree-of") + 1 || args.length];

/** The provider named in a session's spawn args; defaults to Claude. */
export function providerIn(args: readonly string[]): ProviderId {
  const at = args.indexOf("--provider");
  const raw = at >= 0 ? args[at + 1] : args.find((arg) => arg.startsWith("--provider="))?.slice("--provider=".length);
  return isProviderId(raw) ? raw : "claude";
}

/** A copy of a past session runs where that one ran, which isn't always the folder it was started with. */
function whereItRuns(spawn: Kept, folderOf: (id: string) => string): Kept {
  const at = spawn.args.indexOf("--fork");
  const from = at < 0 ? undefined : spawn.args[at + 1];
  if (from === undefined) return spawn;
  let cwd: string;
  try {
    cwd =
      providerIn(spawn.args) === "antigravity" ? (antigravityHistorySession(from)?.cwd ?? spawn.cwd) : folderOf(from);
  } catch {
    // The session looks for the same, so it says so itself and ends.
    return spawn;
  }
  return cwd === spawn.cwd ? spawn : { ...spawn, cwd, args: without(spawn.args, OF_FOLDER) };
}

export class KeptSessions {
  private sessions: Map<string, Kept>;
  /** While all are paused: those that Claude was stopped in, and that go on after. */
  paused: readonly string[] | null;
  /** They are paused since nobody looked for as long as you said, and go on once you do. */
  away: boolean;
  /** Those of the server's limits that you chose. */
  limits: Partial<ServerLimits>;
  /** Those of the server's phone alerts that you chose. */
  alerts: Partial<ServerAlerts>;
  /** Which provider new sessions on this server use when none is picked. */
  defaultProvider: ProviderId;
  /** What you asked to remember the trust in, each with the fingerprint of its settings. */
  trusted: Readonly<Record<string, string>>;

  /** Throws on a file that can't be read: to start with none would lose the sessions in it. */
  constructor(
    private readonly file: string,
    private readonly folderOf: (id: string) => string = sessionCwd,
  ) {
    const { sessions, paused, away, limits, alerts, defaultProvider, trusted } = readKept(file);
    // The restart ended the turn that these were to stop after.
    this.sessions = new Map(sessions.filter(({ stops }) => !stops).map((spawn) => [spawn.id, spawn]));
    this.paused = paused;
    this.away = away;
    this.limits = limits;
    this.alerts = alerts;
    this.defaultProvider = defaultProvider;
    this.trusted = trusted;
  }

  all(): Kept[] {
    return [...this.sessions.values()];
  }

  started({ signIn: _, ...spawn }: Kept): void {
    this.sessions.set(spawn.id, whereItRuns(spawn, this.folderOf));
    this.save();
  }

  /**
   * MoonVane told the session `data`: the trust that holds now, without what you took back, or that the template
   * draft it made is gone, so that it starts as a session like any other from here on.
   */
  told(id: string, data: unknown): void {
    const spawn = this.sessions.get(id);
    if (spawn && isObject(data) && data.type === "template-draft-gone") {
      const args = without(spawn.args, ["--draft-surface"]).filter((arg) => arg !== "--makes-template");
      this.sessions.set(id, { ...spawn, args });
      this.save();
      return;
    }
    const trust = trustedMsgOf(data);
    if (!spawn || !trust) return;
    const { planTrusted: _, ...rest } = spawn;
    const trusted = JSON.stringify(trust.folders);
    const planTrusted = trust.planFolders && { planTrusted: JSON.stringify(trust.planFolders) };
    if (trusted === spawn.trusted && planTrusted?.planTrusted === spawn.planTrusted) return;
    this.sessions.set(id, { ...rest, trusted, ...planTrusted });
    this.save();
  }

  heard(id: string, msg: HostMsg): void {
    const spawn = this.sessions.get(id);
    if (!spawn) return;
    const args = argsAfter(spawn.args, spawn.cwd, msg);
    if (args.join("\0") === spawn.args.join("\0")) return;
    this.sessions.set(id, { ...spawn, args });
    this.save();
  }

  /** Claude Code has a conversation that holds what session `id` is to do. */
  begun(id: string): void {
    const spawn = this.sessions.get(id);
    if (spawn?.first === undefined) return;
    const { first: _, ...rest } = spawn;
    this.sessions.set(id, rest);
    this.save();
  }

  /** Session `id` is to end once its turn does, and doesn't come back with the server. */
  stopsAfter(id: string): void {
    const spawn = this.sessions.get(id);
    if (!spawn) return;
    this.sessions.set(id, { ...spawn, stops: true });
    this.save();
  }

  pause(stopped: readonly string[] | null, away = false): void {
    this.paused = stopped;
    this.away = away;
    this.save();
  }

  limit(limits: Partial<ServerLimits>): void {
    this.limits = { ...this.limits, ...limits };
    this.save();
  }

  alert(alerts: Partial<ServerAlerts>): void {
    this.alerts = { ...this.alerts, ...alerts };
    this.save();
  }

  setDefaultProvider(provider: ProviderId): void {
    this.defaultProvider = provider;
    this.save();
  }

  /** You asked to remember the trust in `place`'s settings, until they change. */
  trust(place: string, fingerprint: string): void {
    const before = this.trusted[place];
    // One that loads what was trusted until now has no yes of its own, and would ask after a restart with nobody there.
    if (before !== undefined && before !== fingerprint) this.pinTrustedBefore(place, before);
    this.trusted = { ...this.trusted, [place]: fingerprint };
    this.save();
  }

  private pinTrustedBefore(place: string, before: string): void {
    for (const [id, spawn] of this.sessions) {
      const { cwd, args } = spawn;
      const repository = repositoryOf(args);
      if (repository === undefined || worktreesOf(repository) !== place || !existsSync(cwd)) continue;
      const isAgy = providerIn(args) === "antigravity";
      const current = isAgy ? antigravityTrustFingerprint(cwd) : worktreeFingerprint(cwd, repository);
      if (current !== before) continue;
      const fp = isAgy ? current : trustFingerprint(cwd);
      this.sessions.set(id, { ...spawn, args: replaced(args, "--trusted-before", fp) });
    }
  }

  /**
   * You took the trust in `place` back. So its sessions no longer go by the yes you gave in them either. Throws when that
   * can't be written, since a restart would then bring the trust back: it still holds then, so you can try again.
   */
  forget(place: string): void {
    const before = { trusted: this.trusted, sessions: new Map(this.sessions) };
    const { [place]: _, ...trusted } = this.trusted;
    this.trusted = trusted;
    for (const [id, spawn] of this.sessions) {
      const { cwd, args } = spawn;
      const repository = repositoryOf(args);
      if (cwd !== place && (repository === undefined || worktreesOf(repository) !== place)) continue;
      this.sessions.set(id, { ...spawn, args: without(args, ["--trusted-before"]) });
    }
    try {
      this.write();
    } catch (err) {
      Object.assign(this, before);
      throw new Error(`The trust can't be taken back now, as the disk still has it: ${(err as Error).message}`);
    }
  }

  ended(id: string): void {
    if (this.sessions.delete(id)) this.save();
  }

  private save(): void {
    try {
      this.write();
    } catch (err) {
      // The sessions themselves run on, so this ends none of them.
      const why = err instanceof Error ? err.message : String(err);
      process.stderr.write(`moonvane: a restart won't bring the sessions back as they are now: ${why}\n`);
    }
  }

  /** At once, so that the power can go right after. Its folder names and words are for this user alone. */
  private write(): void {
    const tmp = `${this.file}.tmp`;
    const { paused, away, limits, alerts, defaultProvider, trusted } = this;
    const kept = {
      sessions: this.all(),
      paused,
      ...(away && { away }),
      limits,
      alerts,
      ...(defaultProvider !== "claude" && { defaultProvider }),
      trusted,
    };
    writeFileSync(tmp, `${JSON.stringify(kept, null, 2)}\n`, { mode: 0o600, flush: true });
    renameSync(tmp, this.file);
    // Else the disk may have the new name later than what it stands for.
    const folder = openSync(dirname(this.file), "r");
    fsyncSync(folder);
    closeSync(folder);
  }
}

const isTrusted = (value: unknown): value is Record<string, string> =>
  isObject(value) && Object.values(value).every((fingerprint) => typeof fingerprint === "string");

function readKept(
  file: string,
): Pick<KeptSessions, "paused" | "away" | "limits" | "alerts" | "defaultProvider" | "trusted"> & { sessions: Kept[] } {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT")
      return {
        sessions: [],
        paused: null,
        away: false,
        limits: {},
        alerts: {},
        defaultProvider: "claude",
        trusted: {},
      };
    throw err;
  }
  const kept: unknown = JSON.parse(text);
  const {
    sessions,
    paused,
    away,
    limits = {},
    alerts = {},
    defaultProvider,
    trusted = {},
  } = isObject(kept) ? kept : {};
  const limited = limitsIn(limits);
  const alerted = alertsIn(alerts);
  const provider: ProviderId = isProviderId(defaultProvider) ? defaultProvider : "claude";
  const stopped = Array.isArray(paused) && paused.every((id) => typeof id === "string") ? paused : null;
  if (!Array.isArray(sessions) || (stopped === null && paused !== null) || !limited || !alerted || !isTrusted(trusted))
    throw new Error(`${file} doesn't have the server's sessions`);
  const spawns = sessions.map((one) => {
    const spawn = poolMainMsgOf(one);
    if (spawn?.type !== "spawn") throw new Error(`${file} has a session that can't be read`);
    const { first, stops } = one as { first?: unknown; stops?: unknown };
    return { ...spawn, ...(typeof first === "string" && { first }), ...(stops === true && { stops: true as const }) };
  });
  return {
    sessions: spawns,
    paused: stopped,
    away: away === true,
    limits: limited,
    alerts: alerted,
    defaultProvider: provider,
    trusted,
  };
}
