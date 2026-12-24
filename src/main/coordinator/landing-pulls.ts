// The pull requests of a coordinator's sessions in Azure DevOps (plan CO14, decision 0088): whether MoonVane can open
// them where `origin` pushes to, which are open, and opening one. `Landings` opens them, on your press alone.

import type { AzureDevOps, DraftPull } from "@moonvane/azure-devops";
import { azureRepoOf, pullsFrom } from "../plans/phase-checks.js";
import { yourPulls } from "../pulls/main-pulls.js";

/** From which branch into which, at the address `to`. */
type Between = { to: string; source: string; target: string };

type PullKey = Parameters<AzureDevOps["endOf"]>[0];

export type LandingPulls = ReturnType<typeof landingPulls>;

export function landingPulls(devOps: () => Pick<AzureDevOps, "state" | "reaches" | "openDraft" | "endOf" | "isOver">) {
  return {
    /** Whether `to` is a repository in Azure DevOps that your sign-in may reach. */
    canOpen(to: string | null): boolean {
      const repo = to === null ? null : azureRepoOf(to);
      return repo !== null && devOps().reaches(repo.organization);
    },
    /** The one of yours that is open there, as of the last sync; also one you opened yourself. */
    listed({ to, source, target }: Between): PullKey | null {
      const repo = azureRepoOf(to);
      const yours = repo && yourPulls(devOps().state());
      const pull = yours && pullsFrom(repo, source, yours).find((p) => p.target === target);
      return pull ? { organization: pull.organization, repositoryId: pull.repositoryId, id: pull.id } : null;
    },
    async open({ to, ...between }: Between, said: Pick<DraftPull, "title" | "description">) {
      const repo = azureRepoOf(to);
      if (!repo) throw new Error(`${to} is no repository in Azure DevOps.`);
      return (await devOps().openDraft({ ...repo, ...between, ...said })).pull;
    },
    /** Whether it was completed or abandoned, asked now. Rejects when Azure DevOps can't say. */
    isOver: (pull: PullKey): Promise<boolean> => devOps().isOver(pull),
    /** The same as of the last sync; false when that can't say. */
    async hasEnded(pull: PullKey): Promise<boolean> {
      const end = await devOps().endOf(pull);
      return end === "completed" || end === "abandoned";
    },
  };
}
