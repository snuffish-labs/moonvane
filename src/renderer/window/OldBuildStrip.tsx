// The strip under the title bar for as long as sessions still finish their turn in the build you left (board QA-moves).

import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { nameOf } from "./sessions.js";
import "./quit-view.css";

interface OldBuildStripProps {
  sessions: readonly SessionSnapshot[];
  notice: (text: string) => void;
}

export function OldBuildStrip({ sessions, notice }: OldBuildStripProps) {
  const [moving, setMoving] = useState(false);
  const running = sessions.filter(({ info }) => info.state === "running" || info.state === "starting");
  // One with nothing left to do moves by itself in a moment.
  const left = running.filter(
    ({ info, ring }) => info.oldBuild && info.state === "running" && (ring === "working" || ring === "waiting"),
  );
  if (left.length === 0) return null;
  const one = left.length === 1;
  const names = left.map(({ info }) => nameOf(info)).join(" and ");
  const move = () => {
    setMoving(true);
    bridge()
      .moveNow()
      .catch((err: unknown) => notice(`Couldn't move the sessions to this build: ${errorText(err)}`))
      // One that began on a message that waited is still there.
      .finally(() => setMoving(false));
  };
  return (
    <div className="kd-quit-waits" role="status">
      <p>
        <strong>
          {left.length} of {running.length} sessions still {one ? "finishes its" : "finish their"} turn in the build you
          left.
        </strong>{" "}
        {left.length > 2
          ? "Each moves here when it is done."
          : `${names} ${one ? "moves here when it is" : "move here when they are"} done.`}
      </p>
      <Button variant="secondary" disabled={moving} onClick={move}>
        Stop and move now
      </Button>
    </div>
  );
}
