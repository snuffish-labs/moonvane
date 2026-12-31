// Whether there is a newer release than the MoonVane that runs (plan LD10, RE1). It asks GitHub without a sign-in, as the
// repository is public, and downloads nothing: there is no auto-update (decision 0003). No Electron import, so tests
// drive it.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import type { NewerBuild } from "../../shared/newer-build.js";

const REPOSITORY = "https://api.github.com/repos/snuffish-labs/moonvane";
/** The newest release; GitHub leaves out drafts. */
const LATEST = "/releases/latest";
/** How many titles the notice has room for. */
const TITLES = 3;

/** The commit in the packaged app's `package.json`, which `npm run package` writes there; null in a checkout. */
export function builtFrom(packageJson: string): string | null {
  const data: unknown = JSON.parse(readFileSync(packageJson, "utf8"));
  return isObject(data) && typeof data.commit === "string" ? data.commit : null;
}

function timeOf(value: unknown): number {
  const at = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (Number.isNaN(at)) throw new Error("GitHub's answer has no time where one belongs");
  return at;
}

/** A commit's title, without the pull request's number that a squash merge ends it with. */
function titleOf(commit: unknown): string {
  const message = isObject(commit) && isObject(commit.commit) ? commit.commit.message : null;
  if (typeof message !== "string") throw new Error("GitHub listed a commit without a message");
  return (message.split("\n")[0] ?? "").replace(/ \(#\d+\)$/, "");
}

type NewerBuildsDeps = {
  /** Where the build you turned down is kept. */
  file: string;
  /** The commit this MoonVane was built from; null in a checkout, which `git pull` updates. */
  mine: string | null;
  get: (url: string) => Promise<Response>;
  /** The window should show this, or nothing. */
  changed: (build: NewerBuild | null) => void;
};

export class NewerBuilds {
  #deps: NewerBuildsDeps;
  #found: NewerBuild | null = null;
  /** The tag of the release you said Not this one to. */
  #notThis: string | null = null;

  constructor(deps: NewerBuildsDeps) {
    this.#deps = deps;
  }

  /** Throws when the file can't be read; the next Not this one replaces it. */
  load(): void {
    if (!existsSync(this.#deps.file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#deps.file, "utf8"));
    if (!isObject(data) || typeof data.notThis !== "string") throw new Error(`${this.#deps.file} names no build`);
    this.#notThis = data.notThis;
  }

  /** The newer build to tell of; null when there is none, or when you turned it down. */
  now(): NewerBuild | null {
    return this.#found?.tag === this.#notThis ? null : this.#found;
  }

  /** Asks GitHub. A failure throws, and what was found before stays. */
  async look(): Promise<void> {
    const { mine, changed } = this.#deps;
    if (mine === null) return;
    this.#found = await this.#newest(mine);
    changed(this.now());
  }

  /** Not this one: nothing is said until there is a release after it. Throws when that can't be kept. */
  turnDown(tag: unknown): void {
    if (this.#found === null || tag !== this.#found.tag) throw new Error("That isn't the newer build.");
    // In one rename, so a crash leaves the old file.
    const tmp = `${this.#deps.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ notThis: tag }, null, 2)}\n`);
    renameSync(tmp, this.#deps.file);
    this.#notThis = this.#found.tag;
    this.#deps.changed(this.now());
  }

  async #newest(mine: string): Promise<NewerBuild | null> {
    const release = await this.#ask(LATEST);
    // There is none yet.
    if (release === null) return null;
    if (!isObject(release) || typeof release.tag_name !== "string" || typeof release.html_url !== "string") {
      throw new Error("GitHub's newest release has no tag or no page");
    }
    const { tag_name: tag, html_url: url } = release;
    const builtAt = timeOf(release.published_at);
    // Its first page has every changed file with its lines; the second has the counts alone.
    const between = await this.#ask(`/compare/${mine}...${tag}?per_page=1&page=2`);
    // The same commit, one that is newer than the release, one GitHub doesn't know, or one beside `main`: a build of
    // your own, which no release replaces.
    if (between === null || !isObject(between) || between.status !== "ahead") return null;
    const { ahead_by: changes, base_commit: base } = between;
    if (typeof changes !== "number" || !isObject(base) || !isObject(base.commit) || !isObject(base.commit.committer)) {
      throw new Error("GitHub compared the builds without saying how far apart they are");
    }
    const listed = await this.#ask(`/commits?sha=${tag}&per_page=${Math.min(TITLES, changes)}`);
    if (!Array.isArray(listed)) throw new Error("GitHub didn't list the newer build's changes");
    return { tag, url, builtAt, yoursAt: timeOf(base.commit.committer.date), changes, newest: listed.map(titleOf) };
  }

  /** GitHub's answer to `path`; null when it has no such thing. */
  async #ask(path: string): Promise<unknown> {
    const res = await this.#deps.get(`${REPOSITORY}${path}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} to ${path}`);
    return res.json();
  }
}
