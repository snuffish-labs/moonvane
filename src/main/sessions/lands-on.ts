// Which branch each branch's work lands on, where you said so (decision 2101), kept in the profile's `lands-on.json` by
// repository. A branch it leaves out lands on the repository's default branch. No Electron import, so tests run it.

import { existsSync, readFileSync } from "node:fs";
import { git } from "@moonvane/core/diff";
import { isObject } from "@moonvane/core/json-file";
import { writeWhole } from "../coordinator/landed.js";

/** By the repository's path, then the branch: the branch its work lands on, or null when it isn't merged anywhere. */
type Kept = Map<string, Map<string, string | null>>;

const isKept = (v: unknown): v is Record<string, Record<string, string | null>> =>
  isObject(v) &&
  Object.values(v).every(
    (of) => isObject(of) && Object.values(of).every((to) => to === null || typeof to === "string"),
  );

export class LandsOnFile {
  #file: string;
  #kept: Kept = new Map();

  constructor(file: string) {
    this.#file = file;
  }

  /** Throws when the file can't be read; the next choice replaces it. */
  load(): void {
    if (!existsSync(this.#file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
    if (!isKept(data)) throw new Error(`${this.#file} doesn't say where branches land`);
    this.#kept = new Map(Object.entries(data).map(([repository, of]) => [repository, new Map(Object.entries(of))]));
  }

  /** The choice of each branch of `repository` that has one. */
  in(repository: string): ReadonlyMap<string, string | null> {
    return this.#kept.get(repository) ?? new Map();
  }

  /** Keeps where `branch` lands; undefined is the default branch again. */
  set(repository: string, branch: string, to: string | null | undefined): void {
    const its = new Map(this.#kept.get(repository));
    if (to === undefined) its.delete(branch);
    else its.set(branch, to);
    this.#keep(repository, its);
  }

  /** Forgets the branches that aren't in `repository` any more, so a new one of the same name starts without a choice. */
  keepOnly(repository: string, branches: ReadonlySet<string>): void {
    const its = this.#kept.get(repository);
    if (!its) return;
    const left = [...its].filter(([branch]) => branches.has(branch));
    if (left.length === its.size) return;
    // Forgotten here also when it can't be written, so that is said once.
    this.#kept.set(repository, new Map(left));
    this.#keep(repository, new Map(left));
  }

  #keep(repository: string, its: Map<string, string | null>): void {
    const next = new Map(this.#kept);
    if (its.size > 0) next.set(repository, its);
    else next.delete(repository);
    writeWhole(this.#file, Object.fromEntries([...next].map(([at, of]) => [at, Object.fromEntries(of)])));
    this.#kept = next;
  }
}

/** The branches work can land on: origin's as last fetched and your own, by name, the one with the newest commit first. */
export async function branchNames(cwd: string): Promise<string[]> {
  const refs = ["refs/heads", "refs/remotes/origin"];
  const out = await git(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)", ...refs]);
  const names = out.split("\n").map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, ""));
  return [...new Set(names)].filter((name) => name && name !== "HEAD");
}

// Names that say others merge into the branch: a line of development, a release, or a version alone.
const TARGET =
  /^(main|master|trunk|dev|develop|development|next|stable|staging)$|^(releases?|maint|maintenance|support|stable)[-/]|^v?\d+(\.\d+)*(\.x)?$/i;

/** More than these are under Another branch…. */
const LIKELY = 5;

/** Of `names`, those the menu lists beside the default branch: by their name, or chosen for other work before. */
export function likelyTargets(names: readonly string[], chosen: Iterable<string | null>): string[] {
  const before = new Set(chosen);
  return names.filter((name) => before.has(name) || TARGET.test(name)).slice(0, LIKELY);
}
