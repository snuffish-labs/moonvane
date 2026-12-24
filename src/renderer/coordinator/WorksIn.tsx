// The strip over a coordinator's view (plan CO3), in the plan strip's place: the folder it works in, that folder's
// branch and remote, how many worktrees its sessions have, and the view's tabs.

import { useEffect, useState } from "react";
import type { WorksIn as Place } from "../../main/sessions/session-folder.js";
import { bridge } from "../bridge.js";
import { TabList } from "../surface/TabList.js";
import { errorText } from "../window/actions.js";
import { counted, folderName, shortPath } from "../window/sessions.js";
import { COORDINATOR_TABS, type CoordinatorTab } from "./coordinator-tab.js";
import "./works-in.css";

/** How often the folder is read again while the window is in front: a branch is switched in a terminal too. */
const READ_MS = 10_000;

/** Where session `id` works, read as it is shown, as the window comes to the front and every READ_MS while it is. */
function usePlace(id: string): Place | { error: string } | null {
  const [read, setRead] = useState<{ id: string; place: Place | { error: string } } | null>(null);
  useEffect(() => {
    let current = true;
    const look = () =>
      bridge()
        .worksIn(id)
        .catch((err: unknown) => ({ error: errorText(err) }))
        .then((place) => {
          if (current) setRead({ id, place });
        });
    void look();
    const timer = setInterval(() => document.hasFocus() && void look(), READ_MS);
    window.addEventListener("focus", look);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [id]);
  return read?.id === id ? read.place : null;
}

export function WorksIn(props: {
  /** The coordinator's session, and its folder. */
  id: string;
  cwd: string;
  /** How many sessions it started, each in a worktree of its own. */
  worktrees: number;
  /** While the session starts, the strip lies under the starting state's scrim. */
  starting: boolean;
  tab: CoordinatorTab;
  onTab: (tab: CoordinatorTab) => void;
}) {
  const { id, cwd, worktrees, starting, tab, onTab } = props;
  const place = usePlace(id);
  const failed = place !== null && "error" in place ? place.error : null;
  const git = place === null || "error" in place ? [] : [place.branch, place.remote];
  const where = [shortPath(cwd), ...git, failed && "couldn't read its branch", counted(worktrees, "worktree")]
    .filter(Boolean)
    .join(" · ");
  return (
    <section aria-label="Works in" className="kd-plan-strip kd-works-in" inert={starting}>
      <span className="kd-works-in-caps">Works in</span>
      <div className="kd-works-in-folder">
        <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
        </svg>
        <strong>{folderName(cwd)}</strong>
        <span className="kd-works-in-where" title={failed ?? where}>
          {where}
        </span>
      </div>
      <TabList label="Coordinator" items={COORDINATOR_TABS} shown={tab} onShow={onTab} />
    </section>
  );
}
