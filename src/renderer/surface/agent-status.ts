// The word and ring for how a subagent does, the same in its panel and on a surface's section.

import type { SubagentInfo } from "@moonvane/core/protocol";
import type { RingState } from "../../ui/components/StatusRing.js";

export const AGENT_STATUS: Record<SubagentInfo["status"], { word: string; ring: RingState }> = {
  running: { word: "Running", ring: "working" },
  completed: { word: "Done", ring: "done" },
  failed: { word: "Failed", ring: "idle" },
  stopped: { word: "Stopped", ring: "idle" },
};
