// Pushing one session's branch for you (plan CO14, decision 0088). The only place where MoonVane pushes a coordinator's
// work: `Landings.push` calls it, for a commit you saw on the page. No Electron import, so tests push to real
// repositories.

import { git } from "@moonvane/core/diff";
import { checkoutOf } from "../sessions/repository.js";
import { addressIn } from "./landing-order.js";

/** What goes to `origin`, whose address you saw as `to`: the commit `tip`, as the branch of that name. */
type Push = { cwd: string; branch: string; tip: string; to: string; onto: { branch: string; commit: string } };

/** How long one push may take: a first one can carry a lot over a slow line. */
const PUSH_MS = 10 * 60_000;

/** For a push from `top`: a refused sign-in fails and says so, and neither git nor ssh asks on a terminal nobody sees. */
async function askingNothing(top: string): Promise<NodeJS.ProcessEnv> {
  const quiet = { GIT_TERMINAL_PROMPT: "0" };
  const yours =
    process.env.GIT_SSH_COMMAND || (await git(top, ["config", "--default", "", "--get", "core.sshCommand"])).trim();
  const ssh = yours || (process.env.GIT_SSH ? "" : "ssh");
  // Another program, such as plink, doesn't know the option.
  return /^(\S*\/)?ssh(\s|$)/.test(ssh) ? { ...quiet, GIT_SSH_COMMAND: `${ssh} -o BatchMode=yes` } : quiet;
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Throws when `tip` changes a file that Git LFS keeps: a hook sends those, so the branch would arrive without them. */
async function checkLfs(top: string, { tip, onto }: Push): Promise<void> {
  const files = await git(top, ["diff", "--name-only", "--no-renames", "-z", `${onto.commit}...${tip}`, "--"]);
  if (!files) return;
  // Three fields for each: the path, `filter` and its value.
  const fields = (await git(top, ["check-attr", "-z", "--stdin", "filter"], undefined, files)).split("\0");
  const at = fields.findIndex((value, i) => i % 3 === 2 && value === "lfs");
  if (at > 0) throw new Error(`Git LFS keeps ${fields[at - 2]}, which MoonVane can't push. Push it from a terminal.`);
}

/** Pushes `tip` to its branch on `origin`, never forced. */
export async function pushBranch(push: Push): Promise<void> {
  const { branch, tip, to } = push;
  const top = checkoutOf(push.cwd);
  await checkLfs(top, push);
  const env = await askingNothing(top);
  // Read last, and here: its worktree can have settings of its own, and a session can have written them.
  const address = await addressIn(top);
  if (address !== to) throw new Error(`From its worktree, origin is ${address ?? "gone"}, which isn't what you saw.`);
  const signal = AbortSignal.timeout(PUSH_MS);
  // By its commit, so nothing goes that was committed since you looked. Only that: no tags, no submodules. The whole
  // name after the colon, and a commit before it, so a branch's name is never read as an option or another ref.
  const what = ["push", "--no-follow-tags", "--recurse-submodules=no", "origin", `${tip}:refs/heads/${branch}`];
  // No hooks: a session can write one, and nobody would see what it does.
  const noHooks = ["-c", "core.hooksPath=/dev/null"];
  await git(top, [...noHooks, ...what], env, undefined, "utf8", signal).catch((err: unknown) => {
    // Only git's own words: the row says whose push it was.
    if (!signal.aborted) throw new Error(errorOf(err).replace(`git -c failed in ${top}: `, ""));
    throw new Error(`Git took longer than ${PUSH_MS / 60_000} minutes to push, so MoonVane stopped it.`);
  });
}

/** Has the branch follow the one on `origin`: what `push -u` does for a branch, but not for a commit. */
export async function followOrigin(cwd: string, branch: string): Promise<void> {
  const top = checkoutOf(cwd);
  await git(top, ["config", `branch.${branch}.remote`, "origin"]);
  await git(top, ["config", `branch.${branch}.merge`, `refs/heads/${branch}`]);
}
