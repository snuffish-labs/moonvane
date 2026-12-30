// Plans written in MoonVane (plan PN2, decision 0069): each a file of its own in the folder's `docs/plans/`, where Run as
// phases finds it, kept out of git by a line in `.git/info/exclude`. No Electron import, so tests use real folders.

import { realpathSync } from "node:fs";
import { mkdir, realpath, unlink, writeFile } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import { type PlanDraft, planMarkdown } from "@moonvane/core/plan";
import type { PhaseEnd } from "../../shared/settings.js";
import { slug } from "../../shared/slug.js";
import { inGit } from "../sessions/session-folder.js";
import { exclude, git } from "./handoffs.js";
import { PLANS_FOLDER } from "./plans.js";

/** What follows a phase of a plan in a folder: Settings' At the end of a phase, and whether git can keep a handoff. */
export type PhaseEnding = { phaseEnd: PhaseEnd; git: boolean };

/** A plan draft of the page or of the profile, checked where it enters main. */
export function planDraftOf(value: unknown): PlanDraft {
  const { name, goal, phases } = isObject(value) ? value : {};
  if (typeof name !== "string" || (goal !== null && typeof goal !== "string") || !Array.isArray(phases))
    throw new Error("MoonVane got a plan it can't read.");
  return {
    name,
    goal,
    phases: phases.map((phase: unknown) => {
      const { name, steps } = isObject(phase) ? phase : {};
      if (typeof name !== "string" || !Array.isArray(steps) || !steps.every((s) => typeof s === "string"))
        throw new Error("MoonVane got a plan's phase it can't read.");
      return { name, steps };
    }),
  };
}

/** Keeps git from seeing `name` in `folder`, a real path, in the repository that folder is really in. */
async function hide(folder: string, name: string): Promise<void> {
  const root = await git(folder, ["rev-parse", "--show-toplevel"]);
  if (!root) throw new Error(`git can't say which repository ${folder} is in`);
  const path = relative(await realpath(root), join(folder, name))
    .split(sep)
    .join("/");
  await exclude(root, `/${path.replace(/[\\*?[]/g, "\\$&")}`);
  // A .gitignore goes over the repository's own ignore list, so a `!` rule there brings the plan back.
  if ((await git(folder, ["check-ignore", "-q", "--", name])) === null)
    throw new Error(
      `git would still see ${path}: a rule with ! in a .gitignore brings it back. Take ${path} out of it.`,
    );
}

type SavedPlansDeps = {
  /** Checks that `cwd` is a folder main handed out (`KnownFolders`). */
  folder(cwd: string): string;
  /** Settings › Sessions' At the end of a phase. */
  phaseEnd(): PhaseEnd;
  /** Whether a plan run used this file, there or not: a new plan under its name would go on with that run. */
  hasRun(file: string): boolean;
};

/** The files saved since launch are the only ones a save may write over. */
export class SavedPlans {
  readonly #files = new Set<string>();
  readonly #deps: SavedPlansDeps;

  constructor(deps: SavedPlansDeps) {
    this.#deps = deps;
  }

  /**
   * Saves a draft as `docs/plans/<name>.md` in `cwd` (`plan:save`), with `-2` and so on when that is taken, and resolves
   * with the file. With `file`, one this saved before, it writes over that one.
   */
  async save(cwd: unknown, draft: unknown, file: unknown): Promise<string> {
    const folder = this.#folder(cwd);
    const plan = planDraftOf(draft);
    if (file !== null) {
      if (typeof file !== "string" || !this.#files.has(file))
        throw new Error("MoonVane writes only over a plan it saved since it started.");
      await writeFile(file, planMarkdown(plan));
      return file;
    }
    return this.saveIn(folder, plan);
  }

  /** Saves `plan` as a new file in `folder`, one of main's own. */
  async saveIn(folder: string, plan: PlanDraft): Promise<string> {
    const markdown = planMarkdown(plan);
    const plans = join(folder, PLANS_FOLDER);
    await mkdir(plans, { recursive: true });
    const real = await realpath(plans);
    const repository = inGit(real) ? real : null;
    const made = await this.#create(join(plans, slug(plan.name, "plan")), markdown, repository);
    if (repository !== null)
      await hide(repository, basename(made)).catch(async (err: unknown) => {
        // A plan git would commit isn't what was asked for, and a second try would leave this one behind.
        await unlink(made);
        throw err;
      });
    this.#files.add(made);
    return made;
  }

  /** What follows a phase of a plan in `cwd` (`plan:ending`). */
  ending(cwd: unknown): PhaseEnding {
    return { phaseEnd: this.#deps.phaseEnd(), git: inGit(realpathSync(this.#folder(cwd))) };
  }

  #folder(cwd: unknown): string {
    if (typeof cwd !== "string") throw new Error("A plan's folder must be a string");
    return this.#deps.folder(cwd);
  }

  /**
   * Writes `<path>.md`, or the first of `<path>-2.md` and on that is free: not there, in no plan run, and not in git's
   * index, which would show a file deleted but not committed as changed. `repository`: its real folder, null outside git.
   */
  async #create(path: string, text: string, repository: string | null): Promise<string> {
    for (let n = 1; ; n++) {
      const file = `${path}${n === 1 ? "" : `-${n}`}.md`;
      if (this.#deps.hasRun(file)) continue;
      if (repository !== null && (await git(repository, ["ls-files", "--", basename(file)]))) continue;
      try {
        await writeFile(file, text, { flag: "wx" });
        return file;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      }
    }
  }
}
