// Runaway session child-process guard (plan PG2): detects sustained high CPU or steadily growing memory on processes a
// session started (excluding Claude Code itself and MoonVane's own processes), deduplicates OS notifications per
// (pid, kind), and strictly scopes SIGTERM termination to live session child PIDs. No Electron import.

import type { PerformanceWarning, ProcessUse, Reading, WarningKind } from "../../shared/performance.js";

export interface GuardThresholds {
  /** Minimum CPU (fraction of one core; 1 = 100%) to count as sustained high CPU. */
  cpuThreshold: number;
  /** How long CPU must stay at/above `cpuThreshold` before warning, in ms. */
  cpuWindowMs: number;
  /** Minimum memory (MB) before monotonic growth triggers a warning. */
  memoryFloorMb: number;
  /** Consecutive strictly/non-decreasing samples required for growing-memory warning. */
  memoryGrowthSamples: number;
  /** Minimum net MB increase across the tracked growth window. */
  memoryGrowthMb: number;
  /** Hard high-memory ceiling (MB) that warns after `cpuWindowMs` even if flat. */
  memoryHighMb: number;
}

export const DEFAULT_GUARD_THRESHOLDS: GuardThresholds = {
  cpuThreshold: 0.85,
  cpuWindowMs: 120_000,
  memoryFloorMb: 512,
  memoryGrowthSamples: 4,
  memoryGrowthMb: 200,
  memoryHighMb: 2048,
};

interface Tracked {
  cpuSince: number | null;
  highMbSince: number | null;
  mbHistory: { at: number; mb: number }[];
}

const MB = 1_000_000;
const keyOf = (session: string, pid: number) => `${session}:${pid}`;
const noticeKey = (pid: number, kind: WarningKind) => `${pid}:${kind}`;

/** Whether `history` shows memory growing by at least `minGrowth` across the last `count` samples without dipping. */
function isGrowing(history: readonly { at: number; mb: number }[], count: number, minGrowth: number): number | null {
  if (history.length < count) return null;
  const recent = history.slice(-count);
  for (let i = 1; i < recent.length; i++) {
    const prev = recent[i - 1];
    const curr = recent[i];
    if (!prev || !curr || curr.mb < prev.mb) return null;
  }
  const first = recent[0];
  const last = recent.at(-1);
  if (!first || !last || last.mb - first.mb < minGrowth) return null;
  return last.at - first.at;
}

/** Updates per-process history and returns any active warnings for that process. */
function evaluateProcess(
  session: string,
  proc: ProcessUse,
  at: number,
  state: Tracked,
  t: GuardThresholds,
): PerformanceWarning[] {
  const cpu = Math.round((proc.cpu ?? 0) * 1000) / 1000;
  const mb = Math.round(proc.memory / MB);
  const out: PerformanceWarning[] = [];

  if (cpu >= t.cpuThreshold) {
    state.cpuSince ??= at;
    const forMs = at - state.cpuSince;
    if (forMs >= t.cpuWindowMs) out.push({ session, pid: proc.pid, name: proc.name, kind: "cpu", cpu, mb, forMs });
  } else {
    state.cpuSince = null;
  }

  state.mbHistory.push({ at, mb });
  if (state.mbHistory.length > t.memoryGrowthSamples + 2) state.mbHistory.shift();

  if (mb >= t.memoryHighMb) {
    state.highMbSince ??= at;
  } else {
    state.highMbSince = null;
  }

  const growthMs = mb >= t.memoryFloorMb ? isGrowing(state.mbHistory, t.memoryGrowthSamples, t.memoryGrowthMb) : null;
  const highMs = state.highMbSince !== null ? at - state.highMbSince : null;
  const memForMs = growthMs ?? (highMs !== null && highMs >= t.cpuWindowMs ? highMs : null);
  if (memForMs !== null) {
    out.push({ session, pid: proc.pid, name: proc.name, kind: "memory", cpu, mb, forMs: memForMs });
  }

  return out;
}

/** Tracks live readings across sessions and detects runaway child processes with deduplicated fresh alerts. */
export class UsageGuard {
  private readonly tracked = new Map<string, Tracked>();
  private readonly notified = new Set<string>();
  private active: PerformanceWarning[] = [];
  private readonly thresholds: GuardThresholds;

  constructor(thresholds: Partial<GuardThresholds> = {}) {
    this.thresholds = { ...DEFAULT_GUARD_THRESHOLDS, ...thresholds };
  }

  warnings(): PerformanceWarning[] {
    return this.active;
  }

  /**
   * Inspects a live reading. Only processes for which `isStoppable(session, pid)` returns true are monitored.
   * Returns current active warnings, whether the list changed, and newly triggered warnings not yet notified.
   */
  observe(
    reading: Reading,
    isStoppable: (session: string, pid: number) => boolean,
  ): { warnings: PerformanceWarning[]; changed: boolean; fresh: PerformanceWarning[] } {
    const seenKeys = new Set<string>();
    const seenPids = new Set<number>();
    const warnings: PerformanceWarning[] = [];

    for (const entry of reading.sessions) {
      for (const proc of entry.processes) {
        if (!isStoppable(entry.session, proc.pid)) continue;
        const k = keyOf(entry.session, proc.pid);
        seenKeys.add(k);
        seenPids.add(proc.pid);
        warnings.push(...evaluateProcess(entry.session, proc, reading.at, this.stateFor(k), this.thresholds));
      }
    }

    this.pruneExited(seenKeys, seenPids);
    warnings.sort((a, b) => b.cpu - a.cpu || b.mb - a.mb || a.pid - b.pid);
    const fresh = this.collectFresh(warnings);
    const changed = JSON.stringify(this.active) !== JSON.stringify(warnings);
    this.active = warnings;
    return { warnings, changed, fresh };
  }

  private stateFor(k: string): Tracked {
    let state = this.tracked.get(k);
    if (!state) {
      state = { cpuSince: null, highMbSince: null, mbHistory: [] };
      this.tracked.set(k, state);
    }
    return state;
  }

  private pruneExited(seenKeys: ReadonlySet<string>, seenPids: ReadonlySet<number>): void {
    for (const k of this.tracked.keys()) {
      if (!seenKeys.has(k)) this.tracked.delete(k);
    }
    for (const k of this.notified) {
      if (!seenPids.has(Number(k.split(":")[0]))) this.notified.delete(k);
    }
  }

  private collectFresh(warnings: readonly PerformanceWarning[]): PerformanceWarning[] {
    const fresh: PerformanceWarning[] = [];
    for (const w of warnings) {
      const nk = noticeKey(w.pid, w.kind);
      if (!this.notified.has(nk)) {
        this.notified.add(nk);
        fresh.push(w);
      }
    }
    return fresh;
  }
}

/** Validates input and terminates a live stoppable child process owned by `session` using SIGTERM. */
export async function stopSessionProcess(
  session: unknown,
  pid: unknown,
  deps: {
    read: () => Promise<Reading>;
    isStoppable: (session: string, pid: number) => boolean;
    kill?: (pid: number, signal: NodeJS.Signals) => void;
  },
): Promise<void> {
  if (typeof session !== "string" || session.trim() === "") throw new Error("No session specified");
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) throw new Error("No process specified");
  const reading = await deps.read();
  const entry = reading.sessions.find((s) => s.session === session);
  const owned = entry?.processes.some((p) => p.pid === pid) ?? false;
  if (!owned || !deps.isStoppable(session, pid)) {
    throw new Error(`Process ${pid} is not a stoppable child process of that session`);
  }
  const terminate = deps.kill ?? ((target: number, sig: NodeJS.Signals) => process.kill(target, sig));
  try {
    terminate(pid, "SIGTERM");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "ESRCH") throw new Error("That process has already ended");
    throw new Error(`Could not stop process ${pid}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Plain-language summary of a warning for OS notifications and status banners. */
export function warningSummary(w: PerformanceWarning, sessionName: string): { title: string; body: string } {
  const cpuPct = `${Math.round(w.cpu * 100)} %`;
  const mem = w.mb < 1000 ? `${Math.round(w.mb)} MB` : `${(w.mb / 1000).toFixed(1)} GB`;
  const mins = Math.max(1, Math.round(w.forMs / 60_000));
  const title = w.kind === "cpu" ? `High CPU in ${sessionName}` : `Growing memory in ${sessionName}`;
  const detail = w.kind === "cpu" ? `${cpuPct} CPU for ${mins} min` : `${mem} and climbing`;
  return { title, body: `${w.name} (PID ${w.pid}) is using ${detail}. Click to inspect in Performance.` };
}
