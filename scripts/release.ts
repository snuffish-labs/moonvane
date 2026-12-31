// Plans a release (.github/workflows/release.yml, decision 2851): which commit of `main`, which version and what its
// notes say. It writes them as the step's outputs; without a `version` there is nothing to release. It changes nothing
// itself.

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const REPOSITORY = "snuffish-labs/moonvane";
/** GitHub refuses notes over 125,000 characters. This many titles stay well under, and nobody reads more. */
const TITLES = 400;

export type Plan = { version: string; commit: string; notes: string } | { nothing: string };

type Asked = {
  /** The tags of the releases so far, such as `v0.1.4`. */
  tags: readonly string[];
  /** `schedule` on Wednesdays; anything else was started by a person. */
  event: string;
  /** Which part of the version to raise. */
  part: string;
  /** The version of the first release. */
  first: string;
  /** The commit to release. */
  commit: string;
  /** The titles of the commits since `tag`, newest first. */
  since: (tag: string) => string[];
};

/** The highest of `tags`; null when no release was made yet. */
function newestOf(tags: readonly string[]): string | null {
  const releases = tags.filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag));
  return releases.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1) ?? null;
}

function raised(tag: string, part: string): string {
  const [major = 0, minor = 0, patch = 0] = tag.slice(1).split(".").map(Number);
  if (part === "patch") return `${major}.${minor}.${patch + 1}`;
  if (part === "minor") return `${major}.${minor + 1}.0`;
  throw new Error(`A release raises patch or minor, not "${part}"`);
}

function notesOf(version: string, news: string): string {
  return `Download the file for your computer under **Assets**:

- **Mac with Apple silicon:** \`MoonVane-${version}-arm64-mac.zip\`
- **Linux on x64:** \`MoonVane-${version}.AppImage\`

Your system stops a downloaded app the first time. [The first start](https://github.com/${REPOSITORY}/blob/v${version}/docs/guide/get-a-newer-build.md#the-first-start) says how to open it.

${news}
`;
}

export function planOf({ tags, event, part, first, commit, since }: Asked): Plan {
  const before = newestOf(tags);
  if (before === null) {
    if (event === "schedule") return { nothing: "There is no release yet, and the first one is made by hand." };
    return { version: first, commit, notes: notesOf(first, "This is the first release of MoonVane.") };
  }
  const titles = since(before);
  if (titles.length === 0) return { nothing: `Nothing was merged and packaged since ${before}.` };
  const version = raised(before, part);
  const rest = titles.length - TITLES;
  const list = titles.slice(0, TITLES).map((title) => `- ${title}`);
  if (rest > 0) list.push(`- and ${rest} more`);
  const all = `[All changes since ${before}](https://github.com/${REPOSITORY}/compare/${before}...v${version})`;
  return { version, commit, notes: notesOf(version, `## What's new\n\n${list.join("\n")}\n\n${all}`) };
}

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

const run = (program: string, ...args: string[]) =>
  execFileSync(program, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const lines = (text: string) => text.split("\n").filter((line) => line !== "");

if (import.meta.main) {
  // The newest commit whose app was built and passed Package's checks.
  const packaged = `repos/${REPOSITORY}/actions/workflows/package.yml/runs?branch=main&event=push&status=success&per_page=1`;
  const commit = run("gh", "api", packaged, "--jq", ".workflow_runs[0].head_sha");
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("No Package run on main has passed");
  const plan = planOf({
    tags: lines(run("git", "tag", "--list", "v*")),
    event: setting("EVENT"),
    part: setting("PART"),
    first: (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version,
    commit,
    since: (tag) => lines(run("git", "log", "--format=%s", `${tag}..${commit}`)),
  });
  if ("nothing" in plan) {
    process.stdout.write(`::notice title=Nothing to release::${plan.nothing}\n`);
  } else {
    process.stdout.write(`::notice title=MoonVane ${plan.version}::From ${plan.commit}\n${plan.notes}`);
    const { version, notes } = plan;
    appendFileSync(
      setting("GITHUB_OUTPUT"),
      `version=${version}\ncommit=${commit}\nnotes<<END-OF-NOTES\n${notes}END-OF-NOTES\n`,
    );
  }
}
