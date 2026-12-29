/** A build of `main` that is newer than the one that runs (plan LD10). */
export type NewerBuild = {
  /** The commit it was built from. */
  commit: string;
  /** When it was ready, and when the last change in the running one was made: milliseconds since 1970. */
  builtAt: number;
  yoursAt: number;
  /** How many changes it has over the running one, and the titles of the newest few. */
  changes: number;
  newest: string[];
  /** Its page on GitHub, which has the files. */
  url: string;
};
