import type { WorkSearch } from "@moonvane/azure-devops/protocol";

/** Where you are in a sprint. */
export type Place = {
  /** The team and its sprint: teams in one project share their sprints. */
  sprint: string | null;
  mine: boolean;
  picked: string | null;
  open: ReadonlySet<number>;
  doneShown: boolean;
};
export const START: Place = { sprint: null, mine: false, picked: null, open: new Set(), doneShown: false };

/** What All items looks for, and the row last moved to by its item's number. */
export type AllAt = WorkSearch & { picked: number | null };

/** DevOps' tab, and where you are in its sprint and in All items. The window keeps it while another view shows, as it does the open item. */
export type DevOpsAt = { tab: "work" | "sprint" | "all"; place: Place; all: AllAt };
export const DEVOPS_START: DevOpsAt = {
  tab: "work",
  place: START,
  all: { words: "", order: "created", done: false, picked: null },
};
