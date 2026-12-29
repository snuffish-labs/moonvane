// Whether the Package workflow has built a newer `main` than the MoonVane that runs (plan LD10). It asks GitHub without a
// sign-in, as the repository is public, and downloads nothing: there is no auto-update (decision 0003). No Electron
// import, so tests drive it.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import type { NewerBuild } from "../../shared/newer-build.js";

const REPOSITORY = "https://api.github.com/repos/snuffish-labs/moonvane";
const RUNS = "/actions/workflows/package.yml/runs?branch=main&event=push&status=success&per_page=1";
/** As long as package.yml keeps the files (`retention-days`): an older build can't be downloaded. */
const KEPT_MS = 14 * 24 * 3_600_000;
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
  now: () => number;
  /** The window should show this, or nothing. */
  changed: (build: NewerBuild | null) => void;
};

export class NewerBuilds {
  #deps: NewerBuildsDeps;
  #found: NewerBuild | null = null;
  /** The commit of the build you said Not this one to. */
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
    return this.#found?.commit === this.#notThis ? null : this.#found;
  }

  /** Asks GitHub. A failure throws, and what was found before stays. */
  async look(): Promise<void> {
    const { mine, changed } = this.#deps;
    if (mine === null) return;
    this.#found = await this.#newest(mine);
    changed(this.now());
  }

  /** Not this one: nothing is said until there is a build after it. Throws when that can't be kept. */
  turnDown(commit: unknown): void {
    if (this.#found === null || commit !== this.#found.commit) throw new Error("That isn't the newer build.");
    // In one rename, so a crash leaves the old file.
    const tmp = `${this.#deps.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ notThis: commit }, null, 2)}\n`);
    renameSync(tmp, this.#deps.file);
    this.#notThis = this.#found.commit;
    this.#deps.changed(this.now());
  }

  async #newest(mine: string): Promise<NewerBuild | null> {
    const runs = await this.#ask(RUNS);
    const run: unknown = isObject(runs) && Array.isArray(runs.workflow_runs) ? runs.workflow_runs[0] : undefined;
    if (run === undefined) return null;
    if (!isObject(run) || typeof run.head_sha !== "string" || typeof run.html_url !== "string") {
      throw new Error("GitHub listed a build without its commit or its page");
    }
    const { head_sha: commit, html_url: url } = run;
    const builtAt = timeOf(run.updated_at);
    if (commit === mine || this.#deps.now() - builtAt > KEPT_MS) return null;
    // Its first page has every changed file with its lines; the second has the counts alone.
    const between = await this.#ask(`/compare/${mine}...${commit}?per_page=1&page=2`);
    // A commit GitHub doesn't know, or one beside `main`: a build of your own, which none on `main` replaces.
    if (between === null || !isObject(between) || between.status !== "ahead") return null;
    const { ahead_by: changes, base_commit: base } = between;
    if (typeof changes !== "number" || !isObject(base) || !isObject(base.commit) || !isObject(base.commit.committer)) {
      throw new Error("GitHub compared the builds without saying how far apart they are");
    }
    const listed = await this.#ask(`/commits?sha=${commit}&per_page=${Math.min(TITLES, changes)}`);
    if (!Array.isArray(listed)) throw new Error("GitHub didn't list the newer build's changes");
    return { commit, url, builtAt, yoursAt: timeOf(base.commit.committer.date), changes, newest: listed.map(titleOf) };
  }

  /** GitHub's answer to `path`; null when it has no such thing. */
  async #ask(path: string): Promise<unknown> {
    const res = await this.#deps.get(`${REPOSITORY}${path}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} to ${path}`);
    return res.json();
  }
}
