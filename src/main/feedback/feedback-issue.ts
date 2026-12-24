// Send feedback, F3: the saved folder filed as a GitHub issue with the person's own `gh` sign-in (decision 0014).
// The screenshot goes on the repository's `feedback` branch, since the REST API can't attach an image to an issue.

import { execFile } from "node:child_process";
import { basename } from "node:path";
import type { Log } from "../app/log.js";
import { type FeedbackSent, moreName, parseReport, pngOf, redact, saveFeedback, titleOf } from "./feedback.js";

/** Where feedback is filed, and the label and branch it uses there. */
export const FEEDBACK_REPO = "snuffish-labs/moonvane";
/** Setting this env var disables invoking `gh` or hitting the GitHub API when sending feedback (e.g. in smoke tests). */
export const DISABLE_FEEDBACK_ISSUE_ENV = "MOONVANE_DISABLE_FEEDBACK_ISSUE";
const LABEL = "feedback";
const BRANCH = "feedback";

/** True when `MOONVANE_DISABLE_FEEDBACK_ISSUE` is set to a truthy value so feedback never touches `gh` or GitHub. */
function filingDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env[DISABLE_FEEDBACK_ISSUE_ENV]?.trim().toLowerCase();
  return value !== undefined && value !== "" && value !== "0" && value !== "false";
}

function assertFilingAllowed(): void {
  if (filingDisabled()) {
    throw new Error(`Filing feedback issues is disabled (${DISABLE_FEEDBACK_ISSUE_ENV}).`);
  }
}

/** `gh` from a Dock or Finder launch, which has no shell PATH: Homebrew's folders on Apple silicon and Intel. */
export const GH_PATHS = ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"];

type Run = (file: string, args: string[]) => Promise<string>;

const run: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve(stdout);
    });
  });

/** The token of the GitHub CLI's sign-in (`gh auth login`); MoonVane keeps none of its own. */
export async function ghToken(runGh: Run = run): Promise<string> {
  assertFilingAllowed();
  for (const gh of GH_PATHS) {
    try {
      return (await runGh(gh, ["auth", "token"])).trim();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      const said = String((err as { stderr?: unknown }).stderr ?? "").trim();
      throw new Error(`The GitHub CLI has no sign-in. Run gh auth login, then send again. ${said}`.trim());
    }
  }
  throw new Error("MoonVane can't find the GitHub CLI (gh). Install it and run gh auth login to file issues.");
}

/**
 * What the issue is made of: the folder's name, its title, feedback.md and context.txt, the marked screenshot, and the other
 * screenshots the user added.
 */
export type IssueParts = {
  folder: string;
  title: string;
  markdown: string;
  context: string;
  png: Buffer;
  more: Buffer[];
};

/** Files the feedback as an issue in `repo` and resolves with its number and page. `api` is GitHub's REST root. */
export async function fileIssue(
  api: string,
  repo: string,
  token: string,
  parts: IssueParts,
): Promise<{ number: number; url: string }> {
  assertFilingAllowed();
  const call = async (method: string, path: string, body?: unknown): Promise<Record<string, unknown> | null> => {
    const res = await fetch(`${api}/repos/${repo}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: body === undefined ? null : JSON.stringify(body),
    });
    if (method === "GET" && res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub said ${res.status} to ${method} ${path}: ${(await res.text()).slice(0, 300)}`);
    return (await res.json()) as Record<string, unknown>;
  };

  if ((await call("GET", `/git/ref/heads/${BRANCH}`)) === null) {
    const about = await call("GET", "");
    const base = await call("GET", `/git/ref/heads/${String(about?.default_branch)}`);
    const sha = (base?.object as { sha?: unknown } | undefined)?.sha;
    if (typeof sha !== "string") throw new Error(`GitHub didn't say where ${repo}'s default branch is`);
    await call("POST", "/git/refs", { ref: `refs/heads/${BRANCH}`, sha });
  }
  /** Stores a screenshot on the branch and resolves with the link that shows it in the issue. */
  const store = async (name: string, png: Buffer) => {
    const path = `feedback/${parts.folder}/${name}`;
    await call("PUT", `/contents/${path}`, {
      message: `Add ${name} for feedback ${parts.folder}`,
      content: png.toString("base64"),
      branch: BRANCH,
    });
    return `https://github.com/${repo}/blob/${BRANCH}/${path}?raw=true`;
  };
  const shot = await store("screenshot.png", parts.png);
  const more: string[] = [];
  for (const [i, png] of parts.more.entries()) more.push(`![Screenshot ${i + 2}](${await store(moreName(i), png)})`);
  const body = [
    `![The window with the marks](${shot})`,
    ...more,
    "",
    parts.markdown,
    ...(parts.context
      ? ["<details><summary>context.txt</summary>", "", "```", parts.context, "```", "</details>"]
      : []),
  ].join("\n");
  const issue = await call("POST", "/issues", { title: parts.title, body, labels: [LABEL] });
  if (typeof issue?.number !== "number" || typeof issue.html_url !== "string") {
    throw new Error("GitHub made the issue but didn't say where");
  }
  return { number: issue.number, url: issue.html_url };
}

/** What sending feedback needs from main. */
type SendDeps = {
  /** Where sent feedback is kept on this computer. */
  dir: string;
  home: string;
  /** The version line, and the diagnostics with the log's end: each read only when the report asks for it. */
  version(): Promise<string>;
  diagnostics(): Promise<string>;
  /** Files the saved feedback as an issue (`fileIssue` with the user's `gh` sign-in). */
  file(parts: IssueParts): Promise<{ number: number; url: string }>;
  log: Log;
};

/**
 * Send feedback (`feedback:send`): saves the report the page sent in its own folder, then files it as an issue. A
 * filing that fails keeps the saved folder and says why, with the error id.
 */
export async function sendFeedback(value: unknown, deps: SendDeps): Promise<FeedbackSent> {
  const { dir, home, log } = deps;
  const report = parseReport(value);
  const ctx = {
    version: report.version ? await deps.version() : "",
    diagnostics: report.logs ? await deps.diagnostics() : "",
    home,
  };
  const saved = await saveFeedback(dir, report, ctx, new Date());
  log.info(`feedback saved in ${saved.folder}`);
  const folder = redact(saved.folder, home);
  try {
    assertFilingAllowed();
    const parts = {
      ...saved,
      folder: basename(saved.folder),
      title: titleOf(report, home),
      png: pngOf(report.marked),
      more: report.more.map(pngOf),
    };
    const issue = await deps.file(parts);
    log.info(`feedback filed as ${issue.url}`);
    return { folder, issue };
  } catch (err) {
    const id = log.error("filing feedback as an issue", err);
    return { folder, issue: { error: `${err instanceof Error ? err.message : String(err)} (error id ${id})` } };
  }
}
