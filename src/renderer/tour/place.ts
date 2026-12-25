/** Where you are in the Tour: the feature you looked at last, by its id, and what you search for. */
export type TourAt = {
  /** Null until you have opened the Tour. */
  feature: string | null;
  query: string;
};
export const TOUR_START: TourAt = { feature: null, query: "" };
