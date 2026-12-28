// MoonVane's GitHub sign-in (plan GH2, decision 2054): the GitHub CLI's own. Main asks for its token for each read and
// each send, never keeps it, and never hands it to a page. No Electron import: tests pass a fake `gh` and `fetch` in.

import { execFile } from "node:child_process";
import { isObject } from "@moonvane/core/json-file";
import { read } from "../api/rest.js";
import type { GitHubAccount } from "../protocol.js";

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

/** The token of the CLI's active account on github.com; ask again for each use. */
export async function cliToken(runGh: Run = run): Promise<string> {
  for (const gh of GH_PATHS) {
    try {
      const token = (await runGh(gh, ["auth", "token", "--hostname", "github.com"])).trim();
      if (token !== "") return token;
      throw new Error("It gave no token");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      const said = String((err as { stderr?: unknown }).stderr ?? "").trim();
      throw new Error(`The GitHub CLI isn't signed in. Run gh auth login, then try again. ${said}`.trim());
    }
  }
  throw new Error("MoonVane can't find the GitHub CLI (gh). Install it and run gh auth login.");
}

/** What reading needs, each with the rights that hold it: private repositories, and the teams you are in. */
const NEEDED = [["repo"], ["read:org", "write:org", "admin:org"]];

/** Who `token` signs in as. It rejects when the token has rights that are too few. */
export async function whoAmI(token: string, get: typeof fetch): Promise<GitHubAccount> {
  const { body: user, headers } = await read("/user", token, get);
  // A fine-grained token doesn't say its rights.
  const rights = headers
    .get("x-oauth-scopes")
    ?.split(",")
    .map((right) => right.trim());
  const lacks = rights && NEEDED.filter((any) => !any.some((right) => rights.includes(right))).map(([right]) => right);
  if (lacks && lacks.length > 0)
    throw new Error(
      `The GitHub CLI's sign-in lacks a right MoonVane needs. Run gh auth refresh -s ${lacks.join(",")}, then try again.`,
    );
  if (!isObject(user) || typeof user.id !== "number" || typeof user.login !== "string")
    throw new Error("GitHub didn't say who the sign-in is");
  // Many never write their name on GitHub.
  return { id: user.id, login: user.login, name: typeof user.name === "string" && user.name ? user.name : user.login };
}
