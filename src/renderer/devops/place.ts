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

/** DevOps' tab and where you are in its sprint. The window keeps it while another view shows, as it does the open item. */
export type DevOpsAt = { tab: "work" | "sprint"; place: Place };
export const DEVOPS_START: DevOpsAt = { tab: "work", place: START };
