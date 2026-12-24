// What home's message box says under its buttons while Run in cloud is picked (decision 1546).

import type { CloudStart } from "../../main/cloud/cloud-start.js";
import { cloudHost } from "../../shared/cloud-host.js";

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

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
  const here = [
    from && from.ahead > 0 && counted(from.ahead, "commit"),
    uncommitted > 0 && counted(uncommitted, "uncommitted file"),
  ].filter((part) => !!part);
  return (
    <div className="kd-home-note">
      <p>
        Opens claude.ai with this task filled in, and you press send there.{" "}
        {host === "GitHub"
          ? `It starts from ${branch} on GitHub.`
          : `Claude clones ${branch} from Azure DevOps with the token in your cloud environment.`}
      </p>
      {here.length > 0 && (
        <p data-warns="">
          {here.join(" and ")} here {from ? `aren’t in ${from.branch} on ${host}` : `aren’t on ${host}`}, so the cloud
          session won’t have them.
        </p>
      )}
      {!from && <p>This clone doesn’t know the default branch, so MoonVane can’t say which commits here it lacks.</p>}
    </div>
  );
}
