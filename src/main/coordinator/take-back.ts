// What taking back a coordinator's message says to its session, and what that session did since it got the message.

import { git } from "@moonvane/core/diff";
import type { SaidBy } from "@moonvane/core/protocol";
import type { Since } from "../../shared/decided.js";
import { inGit } from "../sessions/session-folder.js";
import { workLeftIn } from "../sessions/work-left.js";

/** Characters of the message it quotes: enough to tell it from any other, and what is to be done stays in sight. */
const QUOTED = 200;

/** What the session is told, and as whose words. */
export function noLongerStands(text: string, at: number): { text: string; by: SaidBy } {
  const line = text.replace(/\s+/g, " ").trim().replace(/\.$/, "");
  const quoted = line.length > QUOTED ? `${line.slice(0, QUOTED - 1)}…` : line;
  return {
    text: `The message “${quoted}” no longer stands. Do nothing more on it, and wait for a word from the person you work for.`,
    by: { who: "moonvane", label: "taken back", takenBack: at },
  };
}

/** The commits made in `cwd` after `at` and the files not committed there; rejects when git can't be read. */
export async function doneSince(cwd: string, at: number): Promise<Omit<Since, "turns">> {
  if (!inGit(cwd)) return { commits: 0, subject: null, files: 0 };
  // A commit's time has whole seconds, so one from the second of `at` is from before it. A merge counts as one.
  const log = ["log", "--first-parent", `--since=${Math.floor(at / 1000) + 1}`, "--format=:%s"];
  const [out, { files }] = await Promise.all([git(cwd, log), workLeftIn(cwd)]);
  const subjects = out.split("\n").flatMap((line) => (line.startsWith(":") ? [line.slice(1)] : []));
  return { commits: subjects.length, subject: subjects[0] ?? null, files };
}
