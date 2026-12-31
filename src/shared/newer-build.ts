/** A release of MoonVane that is newer than the one that runs (plan LD10, RE1). */
export type NewerBuild = {
  /** Its tag on GitHub, such as `v0.1.4`. */
  tag: string;
  /** When it was published, and when the last change in the running one was made: milliseconds since 1970. */
  builtAt: number;
  yoursAt: number;
  /** How many changes it has over the running one, and the titles of the newest few. */
  changes: number;
  newest: string[];
  /** Its page on GitHub, which has the files. */
  url: string;
};
