// Which sessions had their pull request merged (issue 2656). The lists only have open ones, so the pull request of a session's
// branch is kept in session-merges.json from when a list has it, and its host is asked how it ended once none does.

import { git } from "@moonvane/core/diff";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type PullKey, pullKeyOf } from "@moonvane/pulls";
import type { LandingHost } from "../../shared/landing.js";
import { addressIn } from "../coordinator/landing-order.js";
import type { LandingPulls } from "../coordinator/landing-pulls.js";
import type { SessionInfo } from "../sessions/sessions.js";
import { defaultTargetOf } from "./session-pull.js";

/**
 * The merged pull request of a session's branch. `target`: the branch it went into. `at`: when MoonVane saw it. `marks`:
 * the session is still to be marked done for it.
 */
export type SessionMerge = { pull: PullKey; target: string; at: number; marks?: true };

/** `to`: where `origin` pushed to then. `tip`: the branch's commit here when MoonVane saw the merge. */
type Kept = Omit<SessionMerge, "at"> & { link: string; to: string; source: string; at?: number; tip?: string };

function keptOf(value: unknown): Kept {
  if (!isObject(value)) throw new Error("what it has isn't a pull request");
  const { link, to, source, target, pull, at, tip, marks } = value;
  if (typeof link !== "string" || typeof to !== "string") throw new Error("a pull request in it has no session");
  if (typeof source !== "string" || typeof target !== "string") throw new Error("a pull request in it has no branches");
  if (at !== undefined && typeof at !== "number") throw new Error("a merge in it has no time");
  return {
    ...{ link, to, source, target, pull: pullKeyOf(pull) },
    ...(at !== undefined && { at }),
    ...(typeof tip === "string" && { tip }),
    ...(marks === true && { marks }),
  };
}

const same = (a: PullKey, b: PullKey) => a.repositoryId === b.repositoryId && a.id === b.id;

export class SessionMerges {
  private readonly kept = new Map<string, Kept>();
  private looking: Promise<void>;
  /** What the file has. */
  private saved = "[]";

  constructor(
    private readonly deps: {
      file: string;
      sessions: () => readonly SessionInfo[];
      /** The branch a session worked on; null when it isn't known. */
      branchOf: (session: SessionInfo) => Promise<string | null>;
      pulls: Pick<LandingPulls, "hostOf" | "listed" | "endOf">;
      /** What `of` says changed. */
      onChange: () => void;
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
      this.saved = JSON.stringify([...this.kept.values()]);
      if (data.length > 0) this.deps.onChange();
    } catch (err) {
      this.deps.log.error("reading session-merges.json", err);
    }
  }

  /** How the session's pull request was merged; undefined while it wasn't, and once the session went on to other work. */
  of(link: string): SessionMerge | undefined {
    const { pull, target, at, marks } = this.kept.get(link) ?? {};
    if (!pull || target === undefined || at === undefined) return undefined;
    return { pull, target, at, ...(marks && { marks }) };
  }

  /** The session was marked done for the merge, or has work again, which the merge says nothing of. */
  counted(link: string): void {
    const was = this.kept.get(link);
    if (!was?.marks) return;
    const { marks: _, ...rest } = was;
    this.kept.set(link, rest);
    void this.next("keeping that a merge was counted", async () => undefined);
  }

  /** Looks once `host` was read. */
  look(host: LandingHost): Promise<void> {
    return this.next("looking for merged pull requests", () => this.lookNow(host));
  }

  /** A turn of session `id` ended, which may have gone on to other work than what was merged. */
  turnEnded(id: string): Promise<void> {
    return this.next("looking what a session went on with", async () => {
      const session = this.deps.sessions().find((s) => s.id === id);
      const was = this.kept.get(session?.link ?? "");
      if (session && was?.at !== undefined) await this.leave(session, was);
    });
  }

  /** One at a time, and saved after each that changed something. */
  private next(what: string, look: () => Promise<void>): Promise<void> {
    this.looking = this.looking.then(async () => {
      try {
        await look();
        const all = JSON.stringify([...this.kept.values()]);
        if (all === this.saved) return;
        await writeJsonAtomic(this.deps.file, [...this.kept.values()]);
        this.saved = all;
      } catch (err) {
        this.deps.log.error(what, err);
      }
    });
    return this.looking;
  }

  private async lookNow(host: LandingHost): Promise<void> {
    for (const session of this.deps.sessions()) {
      // A review's and your own pull request's session follow theirs themselves, a coordinator has no branch, and the
      // folder of one on your server isn't here.
      const { pull, own, coordinator, readOnly, server } = session;
      if (session.link === undefined || pull || own || coordinator || readOnly || server) continue;
      await this.lookAt(session, session.link, host);
    }
  }

  private async lookAt(session: SessionInfo, link: string, host: LandingHost): Promise<void> {
    const { pulls, onChange } = this.deps;
    const was = this.kept.get(link);
    const now = await this.openOf(session, link, host);
    if (now) {
      if (was && was.at === undefined && same(was.pull, now.pull) && was.target === now.target) return;
      this.kept.set(link, now);
      if (was?.at !== undefined) onChange();
      return;
    }
    if (!was || pulls.hostOf(was.to) !== host || (await this.leave(session, was)) || was.at !== undefined) return;
    // Its folder may be gone by now, since a merged branch's worktree is often removed.
    const ended = await pulls.endOf(was.pull, was.to);
    if (ended === null || ended === "unsure") return;
    if (ended.end === "abandoned") this.kept.delete(link);
    if (ended.end !== "completed") return;
    const tip =
      ended.head ?? (await git(session.cwd, ["rev-parse", `refs/heads/${was.source}`]).catch(() => "")).trim();
    const merged: Kept = { ...was, at: Date.now(), marks: true, ...(tip && { tip }) };
    if (await this.wentOn(session, merged)) {
      this.kept.delete(link);
      return;
    }
    this.kept.set(link, merged);
    onChange();
  }

  /** Forgets the pull request of a session that went on to another branch, or with new commits once it was merged. */
  private async leave(session: SessionInfo, was: Kept): Promise<boolean> {
    if (!(await this.wentOn(session, was))) return false;
    this.kept.delete(was.link);
    if (was.at !== undefined) this.deps.onChange();
    return true;
  }

  private async wentOn(session: SessionInfo, { source, target, tip }: Kept): Promise<boolean> {
    const branch = await this.deps.branchOf(session);
    // After a merge you often go back to the branch it went into, or to the main one.
    if (branch !== null && branch !== source)
      return branch !== target && branch !== (await defaultTargetOf(session.cwd));
    if (tip === undefined) return false;
    const has = (ref: string) =>
      git(session.cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then(
        (sha) => sha.trim(),
        () => "",
      );
    // Without the merged commit in this repository, we can't count commits made after it.
    const base = await has(tip);
    if (!base) return false;
    // The target branch may be pruned on origin (for example, a merged parent in a stack).
    const into = await has(`refs/remotes/origin/${target}`);
    const since = ["rev-list", "--count", `refs/heads/${source}`, "--not", base, ...(into ? [into] : [])];
    // The branch, or its whole folder, is gone.
    return Number(await git(session.cwd, since).catch(() => "0")) > 0;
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
