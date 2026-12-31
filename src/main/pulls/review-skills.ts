// The review skills of your own folder of a pull request's repository, and starting one there (plan RV3), or on what a
// session changed in its folder (plan RV6). A pull request's own version of a skill is never read: it could have been
// changed to say all is well. No Electron import.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { git } from "@moonvane/core/diff";
import { type SkillFile, skillsIn } from "@moonvane/core/skills";
import { hostOfKey, numberOfKey, type PullKey, viewedKey } from "@moonvane/pulls";
import type { ReviewSkill, ReviewSkills } from "../../shared/review-skills.js";
import { azureRepoOf } from "../plans/phase-checks.js";
import { checkoutOf, gitHubName, remotesOf, repositoryIn, repositoryOf } from "../sessions/repository.js";
import type { SkillRun } from "../sessions/sessions.js";
import type { LastSkills } from "./last-skills.js";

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

/** What reviewing is called, but not what came of a review, which another skill can fix or post. */
const REVIEWING =
  /((code|PR|pull request) review|review(s|ing)?\b[^.]{0,40}\b(pull requests?|PRs?|code|changes?|diffs?|branch(es)?))\b/;
const OF_ONE = /(?!.{0,30}\breview (comments?|findings?|feedback|notes?|threads?|results?)\b)/;
/** "Use this skill when the user asks to", "Performs a thorough" or "Automated", but no other verb, such as "Fixes". */
const OPENING =
  /(use (this )?(skill )?(when|whenever|to|for) ([\w'-]+ ){0,4}|(runs?|does|performs?|gives?) an? )?([\w-]*[^\Ws] ){0,2}/;
/** A description that starts with reviewing: many others name a review further on. */
const REVIEWS = new RegExp(`^${OF_ONE.source}${OPENING.source}${REVIEWING.source}`, "i");

/** Whether a skill reviews code: its name says so, or its description starts by saying it. */
const reviews = ({ name, description }: Pick<ReviewSkill, "name" | "description">) =>
  /(^|[^a-z])review/i.test(name) || REVIEWS.test(description.trim());

/** The skills `folder` holds for Claude Code. */
const skillsOf = (folder: string) => skillsIn(join(folder, ".claude", "skills"));

/** The project skills a session in `folder` has, as Claude Code finds them: those there and in each folder above it, up to the checkout's top. */
function projectSkills(folder: string): SkillFile[] {
  const top = checkoutOf(folder);
  const found = new Map<string, SkillFile>();
  for (let at = folder; ; at = dirname(at)) {
    for (const skill of skillsOf(at)) if (!found.has(skill.name)) found.set(skill.name, skill);
    if (at === top || dirname(at) === at) return [...found.values()];
  }
}

/** Whether a session in `folder` has a skill named `name`. */
export const hasSkill = (home: string, folder: string, name: string): boolean =>
  [...skillsOf(home), ...projectSkills(folder)].some((s) => s.name === name);

/** Whether `folder` has the pull request's own code checked out: its branch, or the commit it is at. */
async function isOn(folder: string, { source, target, head }: InboxPull): Promise<boolean> {
  const [branch, commit] = await Promise.all([
    git(folder, ["branch", "--show-current"]),
    // None for a repository without a commit.
    git(folder, ["rev-parse", "--verify", "--quiet", "HEAD"]).catch(() => ""),
  ]);
  // A fork's can be named as the branch you are on, such as main.
  return (source !== target && branch.trim() === source) || (head !== null && commit.trim() === head);
}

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
  /** The skill you started last in each repository, by its folder. */
  last: Pick<LastSkills, "in" | "set">;
  /** The skill started, but which one it was couldn't be kept. */
  notKept: (err: unknown) => void;
}

/** A repository's key, as Settings › Accounts has it. */
const keyOf = ({ organization, repositoryId }: Pick<InboxPull, "organization" | "repositoryId">) =>
  `${organization}/${repositoryId}`;

export class SkillReviews {
  constructor(private readonly deps: SkillsDeps) {}

  /** What the Reviews panel lists for a pull request. */
  async of(key: PullKey): Promise<ReviewSkills> {
    const pull = this.#pull(key);
    if (!this.deps.mayRead(pull)) return { folder: null, skills: [], off: true };
    const folder = await this.#folderOf(pull);
    if (folder === null) return { folder, skills: [] };
    // Its author could have changed the skill that is to review it, or what a session there runs. Your own is your own.
    if (pull.group !== "yours" && (await isOn(folder, pull))) return { folder, skills: [], onPull: true };
    return { folder, skills: this.in(folder) };
  }

  /** The review skills a session in `folder` has: the one you used last in its repository first. */
  in(folder: string): ReviewSkill[] {
    const own = skillsOf(this.deps.home).map((s): ReviewSkill => ({ ...s, yours: true }));
    // Of two with one name, Claude Code runs yours.
    const theirs = projectSkills(folder)
      .filter((s) => !own.some((o) => o.name === s.name))
      .map((s): ReviewSkill => ({ ...s, yours: false }));
    const skills = [...theirs, ...own].filter(reviews);
    const last = this.deps.last.in(repositoryIn(folder));
    const first = skills.find((s) => s.name === last?.name);
    if (!last || !first) return skills;
    return [{ ...first, usedAt: last.at }, ...skills.filter((s) => s !== first)];
  }

  /**
   * Starts `name` on what the session with the link `of` changed in `folder`, from one git tree to another, kept `at`
   * that time, as another session there, and answers with its id.
   */
  startOn(
    folder: string,
    of: string,
    name: string,
    { from, to, at }: { from: string; to: string; at: number },
  ): string {
    if (!this.in(folder).some((s) => s.name === name))
      throw new Error(`There is no review skill named ${name} here any more.`);
    const what = `Review what changed in this folder, not a pull request: \`git diff ${from} ${to}\` shows all of it, also what isn't committed or added to git yet.`;
    return this.#started(folder, { name, of, at }, `/${name} ${what}`);
  }

  /** Starts `name` on a pull request, with what you wrote after it, and answers with its session's id. */
  async start(key: PullKey, name: string, more: string): Promise<string> {
    const { folder, skills, onPull } = await this.of(key);
    const { organization, project, repositoryId, id, title, repository, source, me } = this.#pull(key);
    if (onPull) throw new Error(`Your folder of ${repository} has this pull request checked out.`);
    if (folder === null || !skills.some((s) => s.name === name))
      throw new Error(`Your folder of ${repository} has no review skill named ${name} any more.`);
    const pull = { organization, project, repositoryId, id, title, repository, source, me };
    return this.#started(folder, { name, pull }, `/${name} ${id} ${more}`.trim());
  }

  #started(folder: string, skill: SkillRun, message: string): string {
    const session = this.deps.start(folder, skill, message);
    try {
      this.deps.last.set(repositoryIn(folder), { name: skill.name, at: Date.now() });
    } catch (err) {
      this.deps.notKept(err);
    }
    return session;
  }

  #pull(key: PullKey): InboxPull {
    const pull = this.deps.pulls().find((p) => viewedKey(p) === viewedKey(key));
    if (!pull) throw new Error(`${numberOfKey(key)} isn't in your list of pull requests any more.`);
    return pull;
  }

  async #folderOf(pull: InboxPull): Promise<string | null> {
    const picked = this.deps.checkoutOf(keyOf(pull));
    if (picked !== null && existsSync(picked)) return picked;
    const roots = new Set((await this.deps.workedIn()).map(repositoryOf));
    const isIts = (root: string) =>
      existsSync(root) && !this.deps.isTeammates(root) && remotesOf(root).some((url) => isRepositoryOf(url, pull));
    return [...roots].find(isIts) ?? null;
  }
}
