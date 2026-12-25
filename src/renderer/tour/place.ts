/** Where you are in the Tour: the feature you looked at last, by its id; null until you have opened the Tour. */
export type TourAt = { feature: string | null };
export const TOUR_START: TourAt = { feature: null };
