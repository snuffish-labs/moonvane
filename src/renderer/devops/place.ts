import type { WorkSearch } from "@moonvane/azure-devops/protocol";
import type { Editing } from "./item/Edit.js";
import type { Draft } from "./item/Reply.js";

/** Where you are in a sprint. */
export type Place = {
  /** The team and its sprint: teams in one project share their sprints. */
  sprint: string | null;
  picked: string | null;
  open: ReadonlySet<number>;
  doneShown: boolean;
};
export const START: Place = { sprint: null, picked: null, open: new Set(), doneShown: false };

/** What All items looks for, and the row last moved to by its item's number. */
export type AllAt = WorkSearch & { picked: number | null };

export const threadKey = (d: { organization: string; id: number }) => `${d.organization}/${d.id}`;

/** The view's tabs. */
export type DevOpsTab = "work" | "sprint" | "threads" | "all";

/**
 * DevOps' tab, where you are in its sprint and in All items, and the discussion picked in Threads and what you are
 * writing to each item and in its texts, by `threadKey`. The window keeps it while another view shows, as it does the open item.
 */
export type DevOpsAt = {
  tab: DevOpsTab;
  place: Place;
  thread: string | null;
  all: AllAt;
  drafts: Readonly<Record<string, Draft | undefined>>;
  edits: Readonly<Record<string, Editing | undefined>>;
};
export const DEVOPS_START: DevOpsAt = {
  tab: "work",
  place: START,
  thread: null,
  all: { words: "", order: "created", done: false, picked: null },
  drafts: {},
  edits: {},
};
