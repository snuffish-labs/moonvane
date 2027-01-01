// The pull requests of sessions' branches, on GitHub and in Azure DevOps (plan CO14 and OP5): whether MoonVane can open
// them where `origin` pushes to, which are open, and opening one. `Landings` opens a coordinator's and session-pull.ts one
// from a session you started, on your press alone.

import type { AzureDevOps } from "@moonvane/azure-devops";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { GitHub } from "@moonvane/github";
import type { PullEnd, PullKey } from "@moonvane/pulls";
import type { LandingHost } from "../../shared/landing.js";
import { azureRepoOf, pullsFrom } from "../plans/phase-checks.js";
import { yourPulls } from "../pulls/main-pulls.js";
import { gitHubName } from "../sessions/repository.js";

/** From which branch into which, at the address `to`. */
type Between = { to: string; source: string; target: string };
type Branch = Omit<Between, "target">;

/** `ready`: not as a draft, where the repository allows none. */
type Said = { title: string; description: string; ready?: true };

/**
 * The newest pull request of a branch, asked now; `key` null for one the next sync brings. `repository`: where it is on
 * GitHub, `owner/name`, which is another than the branch's when that is a fork.
 */
type Last = { key: PullKey | null; repository?: string; draft: boolean; head: string | null; ended: boolean };

export type LandingPulls = ReturnType<typeof landingPulls>;

const keyOf = ({ organization, repositoryId, id }: PullKey): PullKey => ({ organization, repositoryId, id });
const isOver = (end: string | null) => end === "completed" || end === "abandoned";

function azurePulls(
  devOps: () => Pick<AzureDevOps, "state" | "reaches" | "openDraft" | "endedOf" | "isOver" | "pullFrom">,
) {
  const repoAt = (to: string) => {
    const repo = azureRepoOf(to);
    if (!repo) throw new Error(`${to} is no repository in Azure DevOps.`);
    return repo;
  };
  return {
    nameOf: (to: string) => repoAt(to).repository,
    canOpen: (to: string) => devOps().reaches(repoAt(to).organization),
    from({ to, source }: Branch): InboxPull[] {
      return pullsFrom(repoAt(to), source, yourPulls(devOps().state()) ?? []);
    },
    open: ({ to, ...between }: Between, { title, description }: Said) =>
      devOps().openDraft({ ...repoAt(to), ...between, title, description }),
    async last({ to, source }: Branch): Promise<Last | null> {
      const pull = await devOps().pullFrom({ ...repoAt(to), source, since: 0 });
      return pull && { key: null, draft: pull.draft, head: pull.head, ended: pull.ended !== undefined };
    },
    isOver: (pull: PullKey) => devOps().isOver(pull),
    endOf: (pull: PullKey) => devOps().endedOf(pull),
  };
}

function gitHubPulls(gitHub: () => Pick<GitHub, "state" | "openDraft" | "endedOf" | "isOver" | "pullFrom">) {
  const repoAt = (to: string) => {
    const [organization, repository] = gitHubName(to)?.split("/") ?? [];
    if (!organization || !repository) throw new Error(`${to} is no repository on GitHub.`);
    return { organization, repository };
  };
  return {
    nameOf(to: string) {
      const { organization, repository } = repoAt(to);
      return `${organization}/${repository}`;
    },
    canOpen: (_to: string) => gitHub().state().state === "on",
    from({ to, source }: Branch): InboxPull[] {
      const name = gitHubName(to);
      const now = gitHub().state();
      const open = (now.state === "on" && now.read?.open) || [];
      const isIts = (p: InboxPull) => `${p.organization}/${p.repository}`.toLowerCase() === name;
      return open.filter((p) => p.group === "yours" && p.source === source && p.fork === undefined && isIts(p));
    },
    open: ({ to, ...between }: Between, said: Said) => gitHub().openDraft({ ...repoAt(to), ...between, ...said }),
    last: ({ to, source }: Branch): Promise<Last | null> => gitHub().pullFrom({ ...repoAt(to), source }),
    isOver: (pull: PullKey, to: string) => gitHub().isOver({ ...repoAt(to), ...pull }),
    endOf: (pull: PullKey, to: string) => gitHub().endedOf({ ...repoAt(to), ...pull }),
  };
}

/** `tracked`: the names, `owner/name`, of the repositories on GitHub whose pull requests MoonVane lists. */
export function landingPulls(
  devOps: Parameters<typeof azurePulls>[0],
  gitHub: Parameters<typeof gitHubPulls>[0],
  tracked: () => readonly string[],
) {
  const hosts = { azure: azurePulls(devOps), github: gitHubPulls(gitHub) };
  const hostOf = (to: string | null): LandingHost | null => {
    if (to === null) return null;
    if (azureRepoOf(to)) return "azure";
    return gitHubName(to) ? "github" : null;
  };
  /** What is asked of a pull request MoonVane knows, or of a page that said it could open them. */
  const at = (to: string) => {
    const host = hostOf(to);
    if (host === null) throw new Error(`MoonVane opens no pull requests at ${to}.`);
    return hosts[host];
  };
  return {
    hostOf,
    /** Whether your sign-in may open one there. */
    canOpen: (to: string | null): boolean => to !== null && hostOf(to) !== null && at(to).canOpen(to),
    /** What a page calls the repository. */
    nameOf: (to: string): string => at(to).nameOf(to),
    /** The repository's name when it is on GitHub and its pull requests are in no list, as you don't track it. */
    untracked(to: string | null): string | null {
      const name = to === null || hostOf(to) !== "github" ? null : gitHubName(to);
      return tracked().some((one) => one.toLowerCase() === name) ? null : name;
    },
    /** The one of yours that is open from the branch, as of the last sync; also one you opened yourself, into any branch. */
    listed(between: Branch & { target?: string }): { key: PullKey; draft: boolean; target: string } | null {
      if (hostOf(between.to) === null) return null;
      const from = at(between.to).from(between);
      const pull = from.find((p) => p.target === between.target) ?? from[0];
      return pull ? { key: keyOf(pull), draft: pull.draft, target: pull.target } : null;
    },
    /** The branch's open pull request, whoever opened it, else the newest that ended; asked now. */
    last: (branch: Branch): Promise<Last | null> => at(branch.to).last(branch),
    open: (between: Between, said: Said) => at(between.to).open(between, said),
    /** Whether it was completed or abandoned, asked now. Rejects when the host can't say. */
    isOver: (pull: PullKey, to: string): Promise<boolean> => at(to).isOver(pull, to),
    /** How one that left the lists ended, with its last source commit: null while listed, `unsure` when that can't say. */
    endOf: (pull: PullKey, to: string): Promise<{ end: PullEnd; head: string | null } | "unsure" | null> =>
      at(to).endOf(pull, to),
    /** Whether it was, as of the last sync; false when that can't say. */
    hasEnded: async (pull: PullKey, to: string): Promise<boolean> => {
      const got = await at(to).endOf(pull, to);
      return typeof got === "object" && got !== null && isOver(got.end);
    },
  };
}
