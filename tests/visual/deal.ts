import seconds from "./seconds.json" with { type: "json" };

const known = Object.values(seconds);
const average = known.reduce((sum, one) => sum + one, 0) / known.length;

/** How long a file took in CI. A file that isn't in the list yet counts as an average one. */
export const secondsOf = (file: string): number =>
  (seconds as Record<string, number>)[file.slice(file.lastIndexOf("/") + 1, -".visual.test.ts".length)] ?? average;

/** Deals files out to CI's jobs: the longest first, each to the job with the least to do so far. */
export function deal(files: readonly string[], jobs: number): string[][] {
  const dealt = Array.from({ length: jobs }, () => ({ files: [] as string[], seconds: 0 }));
  // By name where the times are the same, so every job deals alike.
  const longestFirst = [...files].sort((a, b) => secondsOf(b) - secondsOf(a) || (a < b ? -1 : 1));
  for (const file of longestFirst) {
    const least = dealt.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.files.push(file);
    least.seconds += secondsOf(file);
  }
  return dealt.map((job) => job.files);
}
