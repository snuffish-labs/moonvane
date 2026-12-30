// The review skills of your own folder of a pull request's repository, and starting one there (plan RV3). A pull request's
// own version of a skill is never read: it could have been changed to say all is well. No Electron import.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { skillsIn } from "@moonvane/core/skills";
import { hostOfKey, numberOfKey, type PullKey, viewedKey } from "@moonvane/pulls";
import type { ReviewSkill, ReviewSkills } from "../../shared/review-skills.js";
import { azureRepoOf } from "../plans/phase-checks.js";
import { gitHubName, remotesOf, repositoryOf } from "../sessions/repository.js";
import type { SkillRun } from "../sessions/sessions.js";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

type Repo = Pick<InboxPull, "organization" | "project" | "repository">;

/** Whether `address` is where the repository of `pull` is, on its own host. */
export function isRepositoryOf(address: string, pull: Repo & Pick<InboxPull, "repositoryId">): boolean {
  if (hostOfKey(pull) === "github") {
    const name = gitHubName(address);
    return name !== null && same(name, `${pull.organization}/${pull.repository}`);
  }
  const its = azureRepoOf(address);
  return (
    its !== null &&
    same(its.organization, pull.organization) &&
    same(its.project, pull.project) &&
    same(its.repository, pull.repository)
  );
}

/** Whether a skill reviews code: its name says so, or its description says it reviews a change. */
const reviews = ({ name, description }: Pick<ReviewSkill, "name" | "description">) =>
  /review/i.test(name) ||
  /\breview(s|ing)?\b[^.]{0,40}\b(pull requests?|PRs?|code|changes?|diffs?|branch(es)?)\b/i.test(description);

interface SkillsDeps {
  home: string;
  /** The pull requests of both hosts, as the lists have them now. */
  pulls: () => readonly InboxPull[];
  /** The folder Settings › Accounts has for a repository, by its key. */
  checkoutOf: (repository: string) => string | null;
  /** The folders you worked in, the last one first. */
  workedIn: () => Promise<readonly string[]>;
  /** Whether a folder holds a teammate's branch, where no session that can write starts. */
  isTeammates: (folder: string) => boolean;
  /** Whether Settings › Accounts lets Claude read code in its repository. */
  mayRead: (pull: InboxPull) => boolean;
  start: (folder: string, skill: SkillRun, message: string) => string;
}

export class SkillReviews {
  constructor(private readonly deps: SkillsDeps) {}

  /** What the Reviews panel lists for a pull request. */
  async of(key: PullKey): Promise<ReviewSkills> {
    const pull = this.#pull(key);
    if (!this.deps.mayRead(pull)) return { folder: null, skills: [], off: true };
    const folder = await this.#folderOf(pull);
    if (folder === null) return { folder, skills: [] };
    const from = (root: string, yours: boolean) =>
      skillsIn(join(root, ".claude", "skills")).map((s): ReviewSkill => ({ ...s, yours }));
    const own = from(this.deps.home, true);
    // Of two with one name, Claude Code runs yours.
    const theirs = from(folder, false).filter((s) => !own.some((o) => o.name === s.name));
    return { folder, skills: [...theirs, ...own].filter(reviews) };
  }

  /** Starts `name` on a pull request, with what you wrote after it, and answers with its session's id. */
  async start(key: PullKey, name: string, more: string): Promise<string> {
    const { folder, skills } = await this.of(key);
    const { organization, project, repositoryId, id, title, repository, source, me } = this.#pull(key);
    if (folder === null || !skills.some((s) => s.name === name))
      throw new Error(`Your folder of ${repository} has no review skill named ${name} any more.`);
    const pull = { organization, project, repositoryId, id, title, repository, source, me };
    return this.deps.start(folder, { name, pull }, `/${name} ${id} ${more}`.trim());
  }

  #pull(key: PullKey): InboxPull {
    const pull = this.deps.pulls().find((p) => viewedKey(p) === viewedKey(key));
    if (!pull) throw new Error(`${numberOfKey(key)} isn't in your list of pull requests any more.`);
    return pull;
  }

  async #folderOf(pull: InboxPull): Promise<string | null> {
    const picked = this.deps.checkoutOf(`${pull.organization}/${pull.repositoryId}`);
    if (picked !== null && existsSync(picked)) return picked;
    const roots = new Set((await this.deps.workedIn()).map(repositoryOf));
    const isIts = (root: string) =>
      existsSync(root) && !this.deps.isTeammates(root) && remotesOf(root).some((url) => isRepositoryOf(url, pull));
    return [...roots].find(isIts) ?? null;
  }
}
