/** What the Tour marks features by (plan TR15), as its file in the profile has it: ids and dates, nothing else. */
export type TourMarks = {
  /** The day you first used each feature, by its id: "2026-12-26". */
  tried: Record<string, string>;
  /** The features the list held when you last closed the Tour; null until you do, when none counts as new. */
  known: string[] | null;
};
