import { existsSync } from "node:fs";
import {
  folderSettings,
  type LaunchSpec,
  nextSession,
  type SwitchFacts,
  type SwitchTarget,
  trustFingerprint,
} from "@kladler/core";
import type { UIMessage } from "@tanstack/ai";
import { writeStderr } from "../cli/lifecycle.js";
import { decisionLog } from "../decisions/decision-log.js";
import { findScreens } from "../screens/screen-log.js";
import type { Hub } from "./hub.js";
import type { AgentLike } from "./hub-types.js";
import type { SessionFiles } from "./session-files.js";
import { findContracts, findDecisionLines, lineage } from "./session-history.js";

const short = (id: string) => id.slice(0, 8);

/** An agent the runner starts and stops. */
export type RunnerAgent = AgentLike & { start(): Promise<void> };

/** What the runner needs from the rest of vc. */
export type RunnerPorts = {
  hub: Hub;
  files: SessionFiles;
  /**
   * Builds (does not start) the agent for `spec`. Its callbacks must act only while `live()`: a switch makes the
   * agent stale. `effectiveTrust`: project settings load (a fork's folder ran in the CLI, or the user trusted it).
   */
  newAgent: (spec: LaunchSpec, effectiveTrust: boolean, live: () => boolean) => Promise<RunnerAgent>;
  /** Takes the lock on a session under that folder's artifact root; throws when another vc holds it. */
  lock: (cwd: string, sessionId: string) => () => void;
  artifactRoot: (cwd: string) => string;
  sessionCwd: (sessionId: string) => string;
  historyMessages: (sessionId: string) => Promise<UIMessage[]>;
  /** Where a rewind resumes: the message to resume at, or null to start fresh before the first one. */
  rewindAt: (target: Extract<SwitchTarget, { kind: "rewind" }>) => Promise<string | null>;
  stopping: () => boolean;
  /**
   * Remembered trust (plan M2, S3): the fingerprint of the settings the user trusted for good in `cwd`, or null; and
   * where a new "remember for this folder" goes (Klådler's main process keeps them).
   */
  rememberedTrust: (cwd: string) => string | null;
  rememberTrust: (cwd: string, fingerprint: string) => void;
};

/**
 * Runs one Claude Code session at a time for the app: starts the first, switches to another (fork, new,
 * rewind, resume), and brings back what an earlier vc run left for a session. Owns the agent, the session
 * lock, the trust answer per folder and the generation that makes a replaced agent's events stale.
 */
export class SessionRunner {
  agent: RunnerAgent | null = null;
  private generation = 0;
  private switching = false;
  private readonly trustByCwd = new Map<string, boolean>();
  /** The trust the running session started with: a resume in place keeps it. */
  private runningTrusted = false;
  private lockedId: string | null;
  private releaseLock: (() => void) | null;

  constructor(
    private readonly ports: RunnerPorts,
    /** The lock taken before the app started (vc --fork, --continue). */
    lock: { id: string; release: () => void } | null = null,
  ) {
    this.lockedId = lock?.id ?? null;
    this.releaseLock = lock?.release ?? null;
  }

  /**
   * Asks whether to load the folder's project settings, showing what they are. A folder without any has nothing to
   * load, so it runs with the user's settings and nothing is asked (plan step 5).
   */
  private async askTrust(cwd: string): Promise<boolean> {
    const settings = folderSettings(cwd);
    if (!settings.files.length) return false;
    // Taken before asking, so a remembered yes holds to the settings the card showed.
    const fingerprint = trustFingerprint(cwd);
    if (this.ports.rememberedTrust(cwd) === fingerprint) {
      this.ports.hub.notice("Trusted this folder's project settings, as you asked to remember.");
      return true;
    }
    const { trusted, remember } = await this.ports.hub.cards.askTrust(cwd, settings);
    if (remember) this.ports.rememberTrust(cwd, fingerprint);
    return trusted;
  }

  /** Lets go of the session lock (the app is stopping). */
  release(): void {
    this.releaseLock?.();
    this.releaseLock = null;
  }

  /** Starts the run's first session. `trusted` null asks the user. */
  async start(first: {
    cwd: string;
    forkOf: string | null;
    resumeId: string | null;
    trusted: boolean | null;
    brief: string | null;
  }): Promise<void> {
    const { hub } = this.ports;
    const from = first.forkOf ?? first.resumeId;
    if (from) this.restore(from, first.cwd);
    const trusted = first.trusted ?? (await this.askTrust(first.cwd));
    if (this.ports.stopping()) return;
    if (first.resumeId) {
      this.trustByCwd.set(first.cwd, trusted);
      hub.notice(`Resumed session ${short(first.resumeId)} in place.`);
    } else if (!first.forkOf) {
      this.trustByCwd.set(first.cwd, trusted);
      hub.notice(trusted ? "Loaded this folder's project settings." : "Running with your user settings only.");
    }
    await this.launch({
      cwd: first.cwd,
      forkOf: first.forkOf,
      resume: first.resumeId ? { id: first.resumeId, fork: false } : null,
      trusted,
      brief: first.brief,
    });
  }

  private async stopCurrentAgent(): Promise<void> {
    this.generation++;
    const old = this.agent;
    this.agent = null;
    if (!old) return;
    await old.interrupt().catch(() => undefined);
    old.close();
  }

  private async resolveNextTrust(cwd: string, planned: boolean | null): Promise<boolean> {
    if (planned !== null) return planned;
    const trust = await this.askTrust(cwd);
    this.trustByCwd.set(cwd, trust);
    return trust;
  }

  private resetHubForNext(next: ReturnType<typeof nextSession>, target: SwitchTarget): void {
    const { hub } = this.ports;
    const resumeId = next.resume?.id ?? null;
    const { returnTo, origin } = hub.context;
    const nextOrigin = next.origin ?? origin;
    hub.reset(
      {
        cwd: next.cwd,
        forkOf: next.forkOf,
        sessionId: resumeId,
        ...(returnTo !== undefined ? { returnTo } : {}),
        ...(nextOrigin !== undefined ? { origin: nextOrigin } : {}),
        ...(resumeId ? { resumed: true } : {}),
      },
      next.history,
    );
    // A fork or an in-place Resume continues that session: its screens come back, a waiting one waits again.
    if (target.kind === "fork" || target.kind === "resume") this.restore(target.sessionId, next.cwd);
  }

  /** Stops the current agent and starts the chosen session. */
  async switchTo(target: SwitchTarget): Promise<void> {
    const { hub } = this.ports;
    if (this.ports.stopping()) throw new Error("The app is stopping.");
    if (this.switching) throw new Error("Already switching sessions.");
    this.switching = true;
    try {
      const next = nextSession(target, await this.facts(target));
      const acquired = next.lock !== "keep" && next.lock.on ? this.ports.lock(next.cwd, next.lock.on) : null;
      await this.stopCurrentAgent();
      if (next.lock !== "keep") {
        this.release();
        this.releaseLock = acquired;
        this.lockedId = next.lock.on;
      }
      this.resetHubForNext(next, target);
      const trust = await this.resolveNextTrust(next.cwd, next.trusted);
      if (this.ports.stopping()) return;
      hub.notice(
        next.notice ??
          (trust
            ? "New session. Loaded this folder's project settings."
            : "New session. Running with your user settings only."),
      );
      void this.launch({
        cwd: next.cwd,
        forkOf: next.forkOf,
        resume: next.resume ?? null,
        ...(next.resumeAt !== undefined ? { resumeAt: next.resumeAt } : {}),
        trusted: trust,
        brief: null,
      }).catch((e) => {
        hub.notice(`Claude Code did not start: ${(e as Error).message}`);
      });
    } finally {
      this.switching = false;
    }
  }

  /**
   * Picks up a session vc ran before (fork, Resume, --continue): its screens, the latest build contract
   * per mockup, and its decisions, through every session it continues in turn.
   */
  restore(sessionId: string, cwd: string): void {
    const { hub, files } = this.ports;
    const roots = [this.ports.artifactRoot(cwd), files.root];
    hub.continueFrom(sessionId);
    try {
      hub.restoreScreens(findScreens(roots, sessionId));
    } catch (e) {
      writeStderr(`vc: could not bring back screens: ${(e as Error).message}\n`);
    }
    try {
      const chain = new Set(lineage(roots, sessionId));
      hub.contracts.load(findContracts(roots, chain));
      decisionLog(files).continue({ lineage: chain, inherited: findDecisionLines(roots, chain, files.dir) });
    } catch (e) {
      writeStderr(`vc: could not bring back contracts and decisions: ${(e as Error).message}\n`);
    }
  }

  private async launch(spec: LaunchSpec): Promise<void> {
    const gen = ++this.generation;
    const live = () => gen === this.generation && !this.ports.stopping();
    // Project settings are loaded for a fork (its folder ran in the CLI) and when the user trusted the folder.
    const effectiveTrust = Boolean(spec.forkOf || spec.resume?.fork) || spec.trusted;
    this.runningTrusted = effectiveTrust;
    this.ports.hub.setProjectSettings(effectiveTrust);
    const a = await this.ports.newAgent(spec, effectiveTrust, live);
    this.agent = a;
    await a.start();
  }

  private async facts(target: SwitchTarget): Promise<SwitchFacts> {
    const { hub } = this.ports;
    const base: SwitchFacts = {
      here: hub.context.cwd,
      current: hub.context.sessionId,
      lockedId: this.lockedId,
      runningTrusted: this.runningTrusted,
      trustOf: (c) => this.trustByCwd.get(c),
    };
    if (target.kind === "rewind") return { ...base, rewindAt: await this.ports.rewindAt(target) };
    if (target.kind !== "fork" || target.sessionId === base.current) return base;
    const cwd = this.ports.sessionCwd(target.sessionId);
    const exists = existsSync(cwd);
    let history: UIMessage[] = [];
    try {
      if (exists) history = await this.ports.historyMessages(target.sessionId);
    } catch {
      // The fork still carries the whole conversation; only the visible history is missing.
    }
    return { ...base, fork: { cwd, exists, history } };
  }
}
