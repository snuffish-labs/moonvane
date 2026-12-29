// Over the message box while Claude Code runs another model or mode than you picked, until you say OK (boards
// ST-runs-model and ST-runs-mode).

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "../../ui/components/Button.js";
import { modelRunsAs, modeRunsAs } from "./runs-as.js";
import type { SessionViews } from "./session-views.js";
import type { SessionSettings } from "./types.js";
import "./switched.css";

/** The sessions whose line you said OK to, with what it said: a session's chat goes away while you look at another. */
const seen = new Map<string, string>();

function Line(props: { id: string; settings: SessionSettings; current: string | null }) {
  const { id, settings, current } = props;
  const [, draw] = useState(0);
  const model = modelRunsAs(settings, current);
  const mode = modeRunsAs(settings);
  const now = [
    model && `runs ${model.runs}`,
    mode && (settings.runsIn === "default" ? "asks first" : `is in ${mode.runs}`),
  ];
  const says = `Claude Code ${now.filter(Boolean).join(" and ")} now.`;
  const picked = `You picked ${[model?.picked, mode?.picked].filter(Boolean).join(" and ")}.`;
  const differs = model !== null || mode !== null;
  // Once it runs what you picked, the next time is news again.
  useEffect(() => {
    if (!differs) seen.delete(id);
  }, [differs, id]);
  if (!differs || seen.get(id) === says + picked) return null;
  return (
    <div className="kd-switched">
      <p>
        <span role="status">
          <strong>{says}</strong> {picked}
        </span>
        <Button
          variant="secondary"
          onClick={() => {
            seen.set(id, says + picked);
            draw((n) => n + 1);
          }}
        >
          OK
        </Button>
      </p>
    </div>
  );
}

/** Reads the session itself, so that the chat isn't drawn again with each reading of its usage. */
export function RunsAsLine({ views, id }: { views: Pick<SessionViews, "subscribe" | "getSnapshot">; id: string }) {
  const session = useSyncExternalStore(views.subscribe, () => views.getSnapshot().find((s) => s.info.id === id));
  if (!session?.settings) return null;
  return <Line id={id} settings={session.settings} current={session.usage.model} />;
}
