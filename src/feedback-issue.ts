// Send feedback, F3: the saved folder filed as a GitHub issue with the person's own `gh` sign-in (decision 0014).
// The screenshot goes on the repository's `feedback` branch, since the REST API can't attach an image to an issue.

import { execFile } from "node:child_process";
import { moreName } from "./feedback.js";

/** Where feedback is filed, and the label and branch it uses there. */
export const FEEDBACK_REPO = "snuffish/kladler";
const LABEL = "feedback";
const BRANCH = "feedback";

/** `gh` from a Dock or Finder launch, which has no shell PATH: Homebrew's folders on Apple silicon and Intel. */
const GH_PATHS = ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"];

type Run = (file: string, args: string[]) => Promise<string>;

const run: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve(stdout);
    });
  });

/** The token of the GitHub CLI's sign-in (`gh auth login`); Klådler keeps none of its own. */
export async function ghToken(runGh: Run = run): Promise<string> {
  for (const gh of GH_PATHS) {
    try {
      return (await runGh(gh, ["auth", "token"])).trim();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      const said = String((err as { stderr?: unknown }).stderr ?? "").trim();
      throw new Error(`The GitHub CLI has no sign-in. Run gh auth login, then send again. ${said}`.trim());
    }
  }
  throw new Error("Klådler can't find the GitHub CLI (gh). Install it and run gh auth login to file issues.");
}

/**
 * What the issue is made of: the folder's name, its feedback.md and context.txt, the marked screenshot, and the other
 * screenshots the user added.
 */
export type IssueParts = {
  folder: string;
  summary: string;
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
  const title = parts.summary.split("\n")[0]?.slice(0, 80) ?? parts.folder;
  const body = [
    `![The window with the marks](${shot})`,
    ...more,
    "",
    parts.markdown,
    ...(parts.context
      ? ["<details><summary>context.txt</summary>", "", "```", parts.context, "```", "</details>"]
      : []),
  ].join("\n");
  const issue = await call("POST", "/issues", { title, body, labels: [LABEL] });
  if (typeof issue?.number !== "number" || typeof issue.html_url !== "string") {
    throw new Error("GitHub made the issue but didn't say where");
  }
  return { number: issue.number, url: issue.html_url };
}
