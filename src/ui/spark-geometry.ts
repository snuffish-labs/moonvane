// The Spark on a 100 grid (DESIGN.md), and its small cut on a 16 grid for 16px and below.

/** The soft four-point star. */
export const SPARK_PATH = "M50 14 C53 38 62 47 86 50 C62 53 53 62 50 86 C47 62 38 53 14 50 C38 47 47 38 50 14 Z";

/** One of the star's points, pointing up; Twinkle draws it four times, turned by 90°. */
export const PETAL_PATH = "M50 10 C55 30 62 42 50 54 C38 42 45 30 50 10 Z";

/** The moon at the star's top right. */
export const MOON = { cx: 77, cy: 23, r: 6 } as const;

/**
 * The small Spark. Scaled down, the 100-grid star's points are under a pixel wide at 12–14px and blur into a "+",
 * so here they are fuller (about 2px across at the waist) and the moon is half again as big.
 */
export const SMALL_SPARK_PATH = "M8 1.5 Q9 7 14.5 8 Q9 9 8 14.5 Q7 9 1.5 8 Q7 7 8 1.5 Z";

/** One point of the small star, cut at its waists so the four tile the star exactly. */
export const SMALL_PETAL_PATH = "M8 1.5 Q8.5 4.25 10.125 5.875 L8 8 L5.875 5.875 Q7.5 4.25 8 1.5 Z";

/** Its moon turns within the 16 grid, so Orbit never draws outside the box. */
export const SMALL_MOON = { cx: 12.5, cy: 3.5, r: 1.5 } as const;
