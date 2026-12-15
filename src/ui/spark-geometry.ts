// The Spark on a 100 grid (DESIGN.md).

/** The soft four-point star. */
export const SPARK_PATH = "M50 14 C53 38 62 47 86 50 C62 53 53 62 50 86 C47 62 38 53 14 50 C38 47 47 38 50 14 Z";

/** One of the star's points, pointing up; Twinkle draws it four times, turned by 90°. */
export const PETAL_PATH = "M50 10 C55 30 62 42 50 54 C38 42 45 30 50 10 Z";

/** The moon at the star's top right. */
export const MOON = { cx: 77, cy: 23, r: 6 } as const;
