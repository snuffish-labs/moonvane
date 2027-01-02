// What home's message box says, under its buttons, of the coordinator a message goes to (board CO-pick).

import type { CoordinatorHere } from "../../main/sessions/session-folder.js";
import { folderName } from "../window/sessions.js";
import { ANTIGRAVITY_MODELS, MODELS, MODES } from "./choices.js";
import type { StartIn } from "./Home.js";

const keep = (running: number) =>
  running === 0 ? "" : running === 1 ? " The one that runs keeps its own." : ` The ${running} that run keep theirs.`;

/** Once another mode or model is picked than `its` sessions start with: what the message changes. Null until then. */
export function CoordinatorNote(props: {
  its: CoordinatorHere;
  picks: Pick<StartIn, "mode" | "model">;
  defaultModel: string | null;
}) {
  const { its, picks, defaultModel } = props;
  if (its.mode === picks.mode && its.model === picks.model) return null;
  const mode = MODES.find((m) => m.value === picks.mode)?.label ?? "Default mode";
  const allModels = [...MODELS, ...ANTIGRAVITY_MODELS];
  const model =
    picks.model === null
      ? (defaultModel ?? "your default model")
      : (allModels.find((m) => m.value === picks.model)?.label ?? picks.model);
  return (
    <p className="kd-home-note">
      <span>
        The coordinator of {folderName(its.folder)} takes this. The sessions it starts from now on use{" "}
        <strong>{mode}</strong> and <strong>{model}</strong>.{keep(its.running)}
      </span>
    </p>
  );
}
