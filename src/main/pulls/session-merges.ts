// Which sessions had their pull request merged (#2656). The lists only have open ones, so the pull request of a session's
// branch is kept in session-merges.json from when a list has it, and its host is asked how it ended once none does.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type PullKey, pullKeyOf } from "@moonvane/pulls";
import type { LandingHost } from "../../shared/landing.js";
import { addressIn } from "../coordinator/landing-order.js";
import type { LandingPulls } from "../coordinator/landing-pulls.js";
import type { SessionInfo } from "../sessions/sessions.js";
import { defaultTargetOf } from "./session-pull.js";

/** The merged pull request of a session's branch. `target`: the branch it went into. `at`: when MoonVane saw it. */
export type SessionMerge = { pull: PullKey; target: string; at: number };

/** `to`: where `origin` pushed to then. */
type Kept = { link: string; to: string; source: string; target: string; pull: PullKey; at?: number };

function keptOf(value: unknown): Kept {
  if (!isObject(value)) throw new Error("what it has isn't a pull request");
  const { link, to, source, target, pull, at } = value;
  if (typeof link !== "string" || typeof to !== "string") throw new Error("a pull request in it has no session");
  if (typeof source !== "string" || typeof target !== "string") throw new Error("a pull request in it has no branches");
  if (at !== undefined && typeof at !== "number") throw new Error("a merge in it has no time");
  return { link, to, source, target, pull: pullKeyOf(pull), ...(at !== undefined && { at }) };
}

const same = (a: PullKey, b: PullKey) => a.repositoryId === b.repositoryId && a.id === b.id;

export class SessionMerges {
  private readonly kept = new Map<string, Kept>();
  private looking: Promise<void>;

  constructor(
    private readonly deps: {
      file: string;
      sessions: () => readonly SessionInfo[];
      /** The branch a session worked on; null when it isn't known. */
      branchOf: (session: SessionInfo) => Promise<string | null>;
      pulls: Pick<LandingPulls, "hostOf" | "listed" | "endOf">;
      /** What `of` says changed; `merged`: the session whose pull request was merged since the last look. */
      onChange: (merged: string | null) => void;
      log: { error: (what: string, err: unknown) => void };
    },
  ) {
    this.looking = this.read();
  }

  private async read(): Promise<void> {
    try {
      const data = (await readJsonFile(this.deps.file)) ?? [];
      if (!Array.isArray(data)) throw new Error("it is not a list");
      for (const one of data.map(keptOf)) this.kept.set(one.link, one);
      if (data.length > 0) this.deps.onChange(null);
    } catch (err) {
      this.deps.log.error("reading session-merges.json", err);
    }
  }

  /** How the session's pull request was merged; undefined while it wasn't, and once its branch has a new one. */
  of(link: string): SessionMerge | undefined {
    const { pull, target, at } = this.kept.get(link) ?? {};
    return pull && target !== undefined && at !== undefined ? { pull, target, at } : undefined;
  }

  /** Looks once `host` was read, one look at a time. */
  look(host: LandingHost): Promise<void> {
    this.looking = this.looking.then(() =>
      this.lookNow(host).catch((err: unknown) => this.deps.log.error("looking for merged pull requests", err)),
    );
    return this.looking;
  }

  private async lookNow(host: LandingHost): Promise<void> {
    const before = JSON.stringify([...this.kept.values()]);
    for (const session of this.deps.sessions()) {
      // A review's and your own pull request's session follow theirs themselves, a coordinator has no branch, and the
      // folder of one on your server isn't here.
      const { pull, own, coordinator, readOnly, server } = session;
      if (session.link === undefined || pull || own || coordinator || readOnly || server) continue;
      await this.lookAt(session, session.link, host);
    }
    const all = [...this.kept.values()];
    if (JSON.stringify(all) !== before) await writeJsonAtomic(this.deps.file, all);
  }

  private async lookAt(session: SessionInfo, link: string, host: LandingHost): Promise<void> {
    const { pulls, onChange } = this.deps;
    const was = this.kept.get(link);
    const now = await this.openOf(session, link, host);
    if (now) {
      if (was && was.at === undefined && same(was.pull, now.pull)) return;
      this.kept.set(link, now);
      if (was?.at !== undefined) onChange(null);
      return;
    }
    // Its folder may be gone by now, since a merged branch's worktree is often removed.
    if (!was || was.at !== undefined || pulls.hostOf(was.to) !== host) return;
    const end = await pulls.endOf(was.pull, was.to);
    if (end === "abandoned") this.kept.delete(link);
    if (end !== "completed") return;
    this.kept.set(link, { ...was, at: Date.now() });
    onChange(link);
  }

  /** The open pull request of the session's branch on `host`; null for none. */
  private async openOf(session: SessionInfo, link: string, host: LandingHost): Promise<Kept | null> {
    const { pulls, branchOf } = this.deps;
    const to = await addressIn(session.cwd).catch(() => null);
    if (to === null || pulls.hostOf(to) !== host) return null;
    const source = await branchOf(session);
    const open = source === null ? null : pulls.listed({ to, source });
    // One from the main branch, such as a release, is no session's that only works there.
    if (source === null || !open || source === (await defaultTargetOf(session.cwd))) return null;
    return { link, to, source, target: open.target, pull: open.key };
  }
}
