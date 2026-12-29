// What Claude Code runs a session as, when that isn't what you picked: it runs Haiku in Plan as Sonnet, and leaves Auto
// for a model that has none (docs/design/README.md "Session menu", boards ST-runs-model and ST-runs-mode).

import { modelKey, modelName } from "@moonvane/core/model-name";
import type { ModelOption, PermissionMode } from "@moonvane/core/protocol";
import type { SessionSettings } from "./types.js";

const MODE_NAMES: Record<PermissionMode | "dontAsk", string> = {
  default: "Ask first",
  acceptEdits: "Accept edits",
  plan: "Plan",
  auto: "Auto",
  dontAsk: "Read-only",
};

export const modeName = (mode: string): string => Object.entries(MODE_NAMES).find(([m]) => m === mode)?.[1] ?? mode;

/** Whether `id`, as Claude Code names the model that runs, is the model of this row. */
const isModel = (row: ModelOption, id: string) =>
  row.value === id || (row.resolvedModel !== null && modelKey(row.resolvedModel) === modelKey(id));

/** Your pick by name, and what runs in its place. */
export interface RunsAs {
  picked: string;
  runs: string;
}

/** The model that runs (`current`) in place of the one picked; null when it is that one, or either isn't known. */
export function modelRunsAs({ model, models }: SessionSettings, current: string | null): RunsAs | null {
  const row = models.find((m) => m.value === model);
  if (!row?.resolvedModel || current === null || isModel(row, current)) return null;
  const other = models.find((m) => m.value !== "default" && isModel(m, current));
  return { picked: row.displayName, runs: other?.displayName ?? modelName(current) ?? current };
}

/** The mode Claude Code is in, in place of the one picked. */
export function modeRunsAs({ mode, runsIn }: SessionSettings): RunsAs | null {
  return mode === null || runsIn === undefined ? null : { picked: modeName(mode), runs: modeName(runsIn) };
}
