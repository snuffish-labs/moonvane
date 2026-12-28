// Where a session's work is on its way out, on a line under what its coordinator says of it (plan OP5, boards CO-done,
// CO-done-pushed, CO-done-opened and CO-done-failed).

import { numberOfKey } from "@moonvane/pulls/protocol";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { OpenPull, WayOut } from "../../shared/landing.js";
import { counted } from "../window/sessions.js";

/** What stands after its pull request, if that is open; null for nothing. */
function outWords({ next, failed, signIn }: WayOut, commits: number): string | null {
  const why = failed === undefined ? "" : ` · ${failed.replace(/\.$/, "")}`;
  if (next === "push")
    return failed === undefined && commits > 0 ? `↑ ${counted(commits, "commit")}` : `not pushed${why}`;
  if (next === "open" && signIn !== undefined) return "pushed";
  if (next === "open") return failed === undefined ? "pushed · no pull request yet" : `pushed · no pull request${why}`;
  return null;
}

export function WayOutLine({
  info,
  onPull,
}: {
  info: SessionInfo & { wayOut: WayOut };
  onPull: (pull: OpenPull) => void;
}) {
  const { wayOut } = info;
  const { pull } = wayOut;
  const words = outWords(wayOut, info.workLeft?.commits ?? 0);
  if (!pull) return words ?? "pushed";
  return (
    <>
      <button type="button" className="kd-session-link" onClick={() => onPull(pull)}>
        {numberOfKey(pull.key)}
      </button>
      {` · ${pull.draft ? "draft" : "open"}`}
      {words && ` · ${words}`}
    </>
  );
}
