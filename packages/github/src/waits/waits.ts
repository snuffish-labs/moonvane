// What waits for you on GitHub besides reviews (plan GH10): the mentions in discussions, new ones apart from old, and the
// failed runs on your branches with why Claude thinks each failed. A read that couldn't get one keeps what was read last.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BuildCauses, causeOf, causeRequest, MentionNotes } from "@moonvane/pulls";
import type { CodeReads } from "@moonvane/pulls/code-reads";
import type { BuildCause, Discussion, ExplainedBuild, FailedBuild, SetAside } from "@moonvane/pulls/protocol";
import type { BuildsRead } from "./builds.js";
import type { DiscussionsRead } from "./discussions.js";

type Read = {
  account: { id: number };
  discussions: DiscussionsRead | { error: string };
  builds: BuildsRead | { error: string };
};

export class Waits {
  private readonly mentions: MentionNotes;
  private readonly causes: BuildCauses;
  private discussions: Discussion[] = [];
  private missingDiscussions: string[] = [];
  private builds: FailedBuild[] = [];
  private missingBuilds: string[] = [];
  /** When GitHub was first asked since it last answered: what was written later is new. */
  private askedAt: Date | null = null;

  constructor(
    private readonly deps: {
      /** github/mentions.json in the profile. */
      file: string;
      reads: CodeReads;
      mayRead: (build: FailedBuild) => boolean;
      /** A cause came. */
      changed: () => void;
      log: { error(context: string, err: unknown): string };
    },
  ) {
    this.mentions = new MentionNotes(deps.file);
    this.causes = new BuildCauses(
      async (build) =>
        this.causeOf(build).catch((err: unknown) => {
          deps.log.error("Claude's read of a failed run on GitHub", err);
          throw err;
        }),
      deps.changed,
    );
  }

  load(): Promise<void> {
    return this.mentions.load();
  }

  asked(): void {
    this.askedAt ??= new Date();
  }

  /** Takes a read of the repositories `names`, and gives the discussions with a mention not told of yet. */
  read({ account, discussions, builds }: Read, names: readonly string[]): Discussion[] {
    const added = this.discussed(discussions, String(account.id), names);
    this.built(builds);
    return added;
  }

  private discussed(read: Read["discussions"], account: string, names: readonly string[]): Discussion[] {
    if ("error" in read) {
      this.missingDiscussions = [read.error];
      return [];
    }
    const unkept = (err: unknown) => void this.deps.log.error("writing github/mentions.json", err);
    // One renamed since you ticked it comes by its new name.
    const all = new Set([...names, ...read.discussions.map((d) => d.organization)]);
    this.mentions.ask(account, [...all], this.askedAt ?? new Date()).catch(unkept);
    this.askedAt = null;
    const { items, added, written } = this.mentions.read(read.discussions);
    written.catch(unkept);
    this.discussions = items;
    this.missingDiscussions = read.missing;
    return added;
  }

  private built(read: Read["builds"]): void {
    if ("error" in read) {
      this.missingBuilds = [read.error];
      return;
    }
    const kept = this.builds.filter(
      (b) =>
        !b.elsewhere &&
        read.unread.some(
          ({ repositoryId, run }) =>
            repositoryId === b.repositoryId && (!run || (run.pipeline === b.pipeline && run.branch === b.branch)),
        ),
    );
    this.builds = [...read.builds, ...kept].sort((a, b) => b.finished.localeCompare(a.finished));
    this.missingBuilds = read.missing;
    this.want();
  }

  /** Has Claude read what it may of the failures, also when Settings changed what that is. */
  want(): void {
    this.causes.want(this.builds.filter(this.deps.mayRead));
  }

  private causeOf({ step }: FailedBuild) {
    if (!step || "error" in step) throw new Error("A run without a log has nothing to read");
    return this.explain(step);
  }

  /** Why a step failed, from its log alone. */
  async explain(step: Parameters<typeof causeRequest>[1]): Promise<BuildCause> {
    const cwd = await mkdtemp(join(tmpdir(), "moonvane-run-"));
    try {
      return await this.deps.reads.ask(causeRequest(cwd, step), causeOf);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  /** Not now to the mention that waits in a discussion, or that taken back; rejects when it couldn't be kept. */
  async setAside({ organization, id, comment, aside }: SetAside): Promise<void> {
    const at = this.discussions.findIndex(
      (d) => d.organization === organization && d.id === id && d.comment.id === comment,
    );
    const found = this.discussions[at];
    // A read has brought an answer or a later mention since the window showed this one.
    if (!found) throw new Error(`#${id} has changed since. Look at it again.`);
    const { discussion, written } = this.mentions.setAside(found, aside);
    this.discussions = this.discussions.with(at, discussion);
    this.deps.changed();
    try {
      await written;
    } catch (err) {
      throw new Error(this.deps.log.error("keeping what you set aside on GitHub", err));
    }
  }

  /** What there is in the repositories with the ids `tracked` has. */
  in(tracked: Record<string, string>): {
    discussions: Discussion[];
    missingDiscussions: string[];
    builds: ExplainedBuild[];
    missingBuilds: string[];
  } {
    const { missingDiscussions, missingBuilds } = this;
    return {
      discussions: this.discussions.filter((d) => d.repositoryId !== undefined && d.repositoryId in tracked),
      missingDiscussions,
      builds: this.builds
        .filter((b) => b.repositoryId in tracked)
        .map((b) => ({ ...b, cause: this.causes.stateOf(b) })),
      missingBuilds,
    };
  }

  /** You turned GitHub off. What you set aside stays noted. */
  forget(): void {
    this.discussions = [];
    this.builds = [];
    this.missingDiscussions = [];
    this.missingBuilds = [];
    this.askedAt = null;
    this.causes.want([]);
  }
}
