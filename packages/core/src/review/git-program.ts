// Which git to start. On a Mac `/usr/bin/git` is Apple's launcher, which looks up the git of the developer tools at each
// start and uses three times the CPU of that git doing so.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

/** The git Apple's launcher starts, once looked up; null when xcrun can't say. */
let behindLauncher: Promise<string | null> | undefined;

function lookUp(): Promise<string | null> {
  return new Promise((resolve) => {
    // A Mac without the developer tools has none to find: `git` is started then, and says so itself.
    execFile("xcrun", ["--find", "git"], (err, out) => resolve(err ? null : out.trim()));
  });
}

/** The git to start: `git`, except where that is Apple's launcher, which gives the one it would start. */
export async function gitProgram(): Promise<string> {
  if (process.platform !== "darwin") return "git";
  const first = (process.env.PATH ?? "").split(delimiter).find((dir) => dir !== "" && existsSync(join(dir, "git")));
  if (first !== "/usr/bin") return "git";
  behindLauncher ??= lookUp();
  let found = await behindLauncher;
  // An update of Xcode or the command line tools can move it.
  if (found !== null && !existsSync(found)) {
    behindLauncher = lookUp();
    found = await behindLauncher;
  }
  return found !== null && existsSync(found) ? found : "git";
}
