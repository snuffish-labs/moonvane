// MoonVane's own checks when a phase of a plan ends (plan M4, HO2c): read from the session's transcript, its git
// folder and its pull request, not taken from Claude. No Electron import, so tests run them on real folders.

import { execFile } from "node:child_process";
import type { Pull } from "@moonvane/azure-devops/protocol";
import type { OpenPull, TestRun } from "@moonvane/core";

/**
 * A phase that ended, with MoonVane's checks: the plan file (its name) ticks it, the last test run, how many paths are uncommitted,
 * the pull request (null when nothing could tell), and the tokens the session's context holds.
 */
export type PhaseDone = {
  phase: number;
  name: string;
  file: string;
  ticked: boolean;
  tests: TestRun | null;
  uncommitted: number;
  pull: OpenPull | "none" | null;
  tokens: number | null;
};

/**
 * A command that runs tests: a package script named test or check, or a test runner by name. The rule is the
 * runner's own name, so a script with another name (`npm run verify`) isn't taken for one.
 */
const TEST_COMMAND =
  /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|check)\b|(?:npx\s+)?(?:vitest|jest|pytest|rspec|phpunit)\b|go\s+test\b|cargo\s+test\b|dotnet\s+test\b|mvn\s+test\b|gradle\s+test\b|playwright\s+test\b)/;
/** "212 passed", as vitest, jest and pytest end a run; the last one counts, after any per-file lines. */
const PASSED = /(\d+)\s+passed/gi;

type Block = {
  type?: unknown;
  id?: unknown;
  name?: unknown;
  input?: unknown;
  tool_use_id?: unknown;
  content?: unknown;
  is_error?: unknown;
};
type Line = { timestamp?: unknown; isSidechain?: unknown; message?: { content?: unknown } };

/** A tool result's text, whether Claude Code wrote it as a string or as text blocks. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("\n");
}

/** The session's own content blocks, each with when it was written; a subagent's runs are its own, not the phase's. */
function* blocksOf(transcript: string): Generator<{ block: Block; at: number }> {
  for (const raw of transcript.split("\n")) {
    let line: Line;
    try {
      line = JSON.parse(raw) as Line;
    } catch {
      // A blank line, or the one Claude Code is writing right now.
      continue;
    }
    if (line.isSidechain === true || !Array.isArray(line.message?.content)) continue;
    const at = typeof line.timestamp === "string" ? Date.parse(line.timestamp) : Number.NaN;
    for (const block of line.message.content as Block[]) yield { block, at };
  }
}

/** The command of a Bash call that runs tests; null for any other block. */
function testCommand(block: Block): string | null {
  const command = (block.input as { command?: unknown } | undefined)?.command;
  if (block.type !== "tool_use" || block.name !== "Bash" || typeof command !== "string") return null;
  return TEST_COMMAND.test(command) ? command : null;
}

/** The last test run in a transcript (the file's text): a Bash call whose command runs tests, and its result. */
export function lastTestRun(transcript: string): TestRun | null {
  const commands = new Map<unknown, string>();
  let last: TestRun | null = null;
  for (const { block, at } of blocksOf(transcript)) {
    const command = testCommand(block);
    if (command !== null) commands.set(block.id, command);
    const ran = block.type === "tool_result" ? commands.get(block.tool_use_id) : undefined;
    if (ran === undefined) continue;
    const counts = [...textOf(block.content).matchAll(PASSED)];
    last = {
      command: ran,
      passed: block.is_error !== true,
      count: counts.length > 0 ? Number(counts.at(-1)?.[1]) : null,
      at,
    };
  }
  return last;
}

function run(cwd: string, file: string, args: string[]): Promise<{ out: string; err: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, encoding: "utf8" }, (err, out, stderr) => {
      // A program that isn't installed can't say anything; any other failure is its answer.
      if (err && (err as NodeJS.ErrnoException).code === "ENOENT") reject(err);
      else resolve({ out, err: stderr, code: err ? (typeof err.code === "number" ? err.code : 1) : 0 });
    });
  });
}

/** The address `cwd`'s repository is fetched from; empty when it has none. */
export async function originOf(cwd: string): Promise<string> {
  return (await run(cwd, "git", ["remote", "get-url", "origin"]).catch(() => null))?.out.trim() ?? "";
}

type AzureRepo = Pick<Pull, "organization" | "project" | "repository">;

/**
 * The Azure DevOps repository at `remote`, in lower case, as its names ignore case; null when it isn't one. The four
 * addresses it gives: dev.azure.com and the older visualstudio.com, each over https and ssh. An https address leaves
 * the project out when the repository has its name.
 */
export function azureRepoOf(remote: string): AzureRepo | null {
  const address = remote.toLowerCase().replace(/\/+$/, "");
  const match =
    /^https:\/\/(?:[^/@]*@)?dev\.azure\.com\/([^/]+)\/(?:([^/]+)\/)?_git\/([^/]+)$/.exec(address) ??
    /^https:\/\/(?:[^/@]*@)?([^/.]+)\.visualstudio\.com\/(?:defaultcollection\/)?(?:([^/]+)\/)?_git\/([^/]+)$/.exec(
      address,
    ) ??
    /@(?:vs-)?ssh\.(?:dev\.azure|visualstudio)\.com(?::|:22\/)v3\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(address);
  if (!match) return null;
  const [, organization = "", project, repository = ""] = match;
  return {
    organization: decodeURIComponent(organization),
    project: decodeURIComponent(project ?? repository),
    repository: decodeURIComponent(repository),
  };
}

/** Those of `pulls` open from `branch` of `repo`: one branch can have several, each to another target. */
export function pullsFrom<P extends Pull>(repo: AzureRepo, branch: string, pulls: readonly P[]): P[] {
  return pulls.filter(
    (p) =>
      p.source === branch &&
      p.organization.toLowerCase() === repo.organization &&
      p.project.toLowerCase() === repo.project &&
      p.repository.toLowerCase() === repo.repository,
  );
}

/**
 * The pull request open from `branch`: one of the user's own in Azure DevOps (`yours`, null while signed out) for
 * this repository, else GitHub's through `gh`. Null when neither can tell (no remote it knows, signed out, `gh`
 * missing), so the card leaves the row out rather than guess; `"none"` when one can and there is none.
 */
export async function openPull(
  cwd: string,
  branch: string,
  yours: readonly Pull[] | null,
): Promise<OpenPull | "none" | null> {
  const remote = await originOf(cwd);
  const azure = azureRepoOf(remote);
  if (azure) {
    if (!yours) return null;
    const [pull] = pullsFrom(azure, branch, yours);
    return pull ? { number: pull.id, url: pull.url } : "none";
  }
  if (!remote.includes("github.com")) return null;
  const gh = await run(cwd, "gh", ["pr", "view", branch, "--json", "number,url,state"]).catch(() => null);
  if (!gh) return null;
  if (gh.code !== 0) return /no (?:open )?pull requests? found/i.test(gh.err) ? "none" : null;
  const pr = JSON.parse(gh.out) as { number: number; url: string; state: string };
  return pr.state === "OPEN" ? { number: pr.number, url: pr.url } : "none";
}
