// The Crescent Vane on a 100 grid (DESIGN.md), and its fuller small cut on a 16 grid for 16px and below.

/** The crescent moon cradling the directional vane, on the 100 grid. */
export const CRESCENT_PATH = "M37.2 20.4 A34 34 0 1 0 79.6 62.8 A30 30 0 1 1 37.2 20.4 Z";

/** The NE directional vane dart nestled inside the crescent, on the 100 grid. */
export const VANE_PATH = "M86 14 L54 30 L63 37 L70 46 Z";

/** The central pivot jewel anchoring the crescent and vane on the 100 grid. */
export const PIVOT = { cx: 53, cy: 47, r: 4.5 } as const;

/** Moonlit Orbit's quarter arc and leading satellite pip on the 100 grid. */
export const ORBIT_ARC_PATH = "M50 11 A39 39 0 0 1 89 50";
export const ORBIT_PIP = { cx: 89, cy: 50, r: 4.5 } as const;

/** Twinkle's four cardinal compass ticks around the mark on the 100 grid. */
export const CARDINAL_TICKS = [
  { x: 46.5, y: 7, width: 7, height: 13, rx: 3.5 },
  { x: 80, y: 46.5, width: 13, height: 7, rx: 3.5 },
  { x: 46.5, y: 80, width: 7, height: 13, rx: 3.5 },
  { x: 7, y: 46.5, width: 13, height: 7, rx: 3.5 },
] as const;

/**
 * The small Crescent Vane on a 16 grid for 16px and below (12px pills, 14px rows, 16px menu bar): a fuller crescent
 * spine and bolder vane dart with the sub-pixel pivot omitted so the silhouette stays sharp at small sizes.
 */
export const SMALL_CRESCENT_PATH = "M6.6 3 A5.7 5.7 0 1 0 13 9.4 A4.6 4.6 0 1 1 6.6 3 Z";

/** The bolder NE vane dart on the 16 grid. */
export const SMALL_VANE_PATH = "M14.2 1.8 L8 5 L9.6 6.4 L11 8 Z";

/** Moonlit Orbit's quarter arc and leading pip kept strictly inside the 16 grid. */
export const SMALL_ORBIT_ARC_PATH = "M8 1.5 A6.5 6.5 0 0 1 14.5 8";
export const SMALL_ORBIT_PIP = { cx: 14.5, cy: 8, r: 1.2 } as const;

/** Twinkle's four cardinal ticks on the 16 grid. */
export const SMALL_CARDINAL_TICKS = [
  { x: 7.2, y: 1, width: 1.6, height: 2.8, rx: 0.8 },
  { x: 12.2, y: 7.2, width: 2.8, height: 1.6, rx: 0.8 },
  { x: 7.2, y: 12.2, width: 1.6, height: 2.8, rx: 0.8 },
  { x: 1, y: 7.2, width: 2.8, height: 1.6, rx: 0.8 },
] as const;
