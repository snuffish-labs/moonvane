// What home's message box says under its buttons while Run in cloud is picked (decision 1546), or your server (plan SV6).

import type { CloudRepository, CloudStart } from "../../main/cloud/cloud-start.js";
import { cloudHost } from "../../shared/cloud-host.js";
import type { ServerStart } from "./server-start.js";

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What of the folder's work isn't in `start`, so not where the session runs: `what` lacks it. */
function Lacks({ start, uncommitted, what }: { start: CloudRepository; uncommitted: number; what: string }) {
  const { from, repository } = start;
  const host = cloudHost(repository);
  const here = [
    from && from.ahead > 0 && counted(from.ahead, "commit"),
    uncommitted > 0 && counted(uncommitted, "uncommitted file"),
  ].filter((part) => !!part);
  const one = (from?.ahead ?? 0) + uncommitted === 1;
  return (
    <>
      {here.length > 0 && (
        <p data-warns="">
          {here.join(" and ")} here {one ? "isn’t" : "aren’t"} {from ? `in ${from.branch} on ${host}` : `on ${host}`},
          so {what} won’t have {one ? "it" : "them"}.
        </p>
      )}
      {!from && <p>This clone doesn’t know the default branch, so MoonVane can’t say which commits here it lacks.</p>}
    </>
  );
}

/**
 * Under the buttons while your server is picked: where the session gets its code and what of the folder it won't have,
 * or why a folder picked since can't go there.
 */
export function ServerNote(props: { there: ServerStart; start: CloudStart | undefined; uncommitted: number }) {
  const { there, start, uncommitted } = props;
  if ("refused" in there)
    return (
      <p className="kd-home-note">
        Run on {there.name} isn’t for this folder now: {there.refused}
      </p>
    );
  if (there.repository === null) return null;
  return (
    <div className="kd-home-note">
      <p>
        {there.name} brings its clone of {there.repository} up to date, and the session gets a branch and a folder of
        its own there.
      </p>
      {start && !("refused" in start) && <Lacks {...{ start, uncommitted }} what="the session" />}
    </div>
  );
}

/**
 * Under the buttons while Run in cloud is picked (board CL-new): what Send does and what of the folder the cloud session
 * won't have, or why a folder picked since can't go there. Null with nothing to say.
 */
export function CloudNote({ start, uncommitted }: { start: CloudStart | undefined; uncommitted: number }) {
  if (!start) return null;
  if ("refused" in start)
    return (
      <p className="kd-home-note">Run in cloud isn’t for this folder: {start.refused} It runs on this computer.</p>
    );
  const { from, repository } = start;
  const host = cloudHost(repository);
  const branch = from?.branch ?? "the repository’s default branch";
  return (
    <div className="kd-home-note">
      <p>
        Opens claude.ai with this task filled in, and you press send there.{" "}
        {host === "GitHub"
          ? `It starts from ${branch} on GitHub.`
          : `Claude clones ${branch} from Azure DevOps with the token in your cloud environment.`}
      </p>
      <Lacks {...{ start, uncommitted }} what="the cloud session" />
    </div>
  );
}
